import {
  ExportAuditLogQueryParams,
  ListAuditLogQueryParams,
  ListAuditLogResponse,
} from '@cadenway/contracts/validators/public/organizations';
import { ZodValidationPipe } from '@cadenway/nest-common';
import { Controller, Get, Inject, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { z } from 'zod';

import { toQueryList } from '../../../../../../presentation/http/mappers/query-parameters.mapper.js';
import { conformBody } from '../../../../../../problems/upstream-answer.js';
import {
  relayUpstream,
  type AcceptedProblems,
} from '../../../../../../problems/upstream-problem.js';
import { CredentialGuard } from '../../../../../auth/public/credential/credential-guard.js';
import { RateLimitGuard } from '../../../../../rate-limit/public/requests/rate-limit-guard.js';
import type { AuditLogFile } from '../../../../application/models/audit-log/audit-log-file.model.js';
import type { AuditLogFilter } from '../../../../application/models/audit-log/audit-log-filter.model.js';
import { ExportAuditLog } from '../../../../application/use-cases/queries/audit-log/export-audit-log/export-audit-log.use-case.js';
import { ListAuditLog } from '../../../../application/use-cases/queries/audit-log/list-audit-log/list-audit-log.use-case.js';

/**
 * Constant LIST_PROBLEMS
 *
 * @description
 * Client errors of organization-service that `GET /v1/organization/audit-log` answers as they
 * are: an invalid filter, an inconsistent period or a cursor sent with other filters
 * (`400 request.invalid`), a member or a guest (`403 organization.role-forbidden`), a caller who
 * left the organization (`404 organization.not-found`). Any other is `503 upstream.failed`.
 *
 * @type {AcceptedProblems}
 */
const LIST_PROBLEMS: AcceptedProblems = {
  400: ['request.invalid'],
  403: ['organization.role-forbidden'],
  404: ['organization.not-found'],
};

/**
 * Constant EXPORT_PROBLEMS
 *
 * @description
 * Those of the list, and `422 audit-log.export-row-limit-reached` (`details.maxRows`) beyond
 * 10,000 entries, answered before any CSV byte.
 *
 * @type {AcceptedProblems}
 */
const EXPORT_PROBLEMS: AcceptedProblems = {
  ...LIST_PROBLEMS,
  422: ['audit-log.export-row-limit-reached'],
};

/**
 * Constant LIST_QUERY
 *
 * @description
 * The query of the list: the categories comma-separated (`style: form`, `explode: false`), or
 * repeated, which Express hands over as a list; an unknown parameter answers
 * `400 request.invalid`, as the contract says.
 */
const LIST_QUERY = ListAuditLogQueryParams.extend({
  category: z.preprocess(toQueryList, ListAuditLogQueryParams.shape.category),
}).strict();

/** The query of the export, read as the one of the list without the page members. */
const EXPORT_QUERY = ExportAuditLogQueryParams.extend({
  category: z.preprocess(toQueryList, ExportAuditLogQueryParams.shape.category),
}).strict();

/** The filters of a validated query, only the members that are present. */
function toFilter(query: z.output<typeof EXPORT_QUERY>): AuditLogFilter {
  return {
    ...(query.category === undefined ? {} : { category: query.category }),
    ...(query.actorId === undefined ? {} : { actorId: query.actorId }),
    ...(query.occurredFrom === undefined ? {} : { occurredFrom: query.occurredFrom }),
    ...(query.occurredTo === undefined ? {} : { occurredTo: query.occurredTo }),
  };
}

/**
 * Class AuditLogController
 *
 * @description
 * The "Journal d'audit" routes of `openapi/public/organizations.yaml`: one page of the audit log
 * of the current organization, and its CSV export. Session only: `CredentialGuard` answers a
 * personal API token `403 auth.api-token-not-accepted`, and a session without a current
 * organization `403 organization.not-selected` (or `organization.mfa-required`), before any call;
 * `If-Organization-Match` is checked next. organization-service decides who may read the log
 * (owner and admins) and keeps it. Every answer, errors included, carries
 * `Cache-Control: private, no-store` (see `createGatewayApplication`).
 */
@Controller('v1/organization/audit-log')
@UseGuards(CredentialGuard, RateLimitGuard)
export class AuditLogController {
  // #region Constructor
  /** Receives the use cases of the audit log routes. */
  public constructor(
    @Inject(ListAuditLog) private readonly listing: ListAuditLog,
    @Inject(ExportAuditLog) private readonly exporting: ExportAuditLog,
  ) {}
  // #endregion

  // #region Methods
  /**
   * `GET /v1/organization/audit-log`: one page of entries, the most recent first, with the
   * filters and the cursor relayed unchanged and `nextCursor` answered as organization-service
   * gave it.
   */
  @Get()
  @CredentialGuard.requires({
    operationId: 'listAuditLog',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async listAuditLog(
    @Query(new ZodValidationPipe(LIST_QUERY)) query: z.output<typeof LIST_QUERY>,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof ListAuditLogResponse>> {
    const page = await relayUpstream(response, LIST_PROBLEMS, () =>
      this.listing.execute({
        ...toFilter(query),
        ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
        limit: query.limit,
      }),
    );
    return conformBody('organization-service', 'listAuditLog', ListAuditLogResponse, page);
  }

  /**
   * `GET /v1/organization/audit-log/export`: streams the CSV organization-service produces, with
   * its safe filename in `Content-Disposition`. Every refusal comes before the first byte and is
   * answered as a problem; a failure once the file has started closes the connection, so that the
   * browser never keeps a truncated file. A client that goes away cancels the upstream body. The
   * transfer shares the request budget of the gateway.
   */
  @Get('export')
  @CredentialGuard.requires({
    operationId: 'exportAuditLog',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async exportAuditLog(
    @Query(new ZodValidationPipe(EXPORT_QUERY)) query: z.output<typeof EXPORT_QUERY>,
    @Res() response: Response,
  ): Promise<void> {
    const lifetime = new AbortController();
    const disconnect = (): void => {
      if (!response.writableFinished) lifetime.abort();
    };
    response.once('close', disconnect);
    try {
      const file: AuditLogFile = await relayUpstream(response, EXPORT_PROBLEMS, () =>
        this.exporting.execute(toFilter(query), lifetime.signal),
      );
      response.status(200);
      response.setHeader('Content-Type', 'text/csv; charset=utf-8');
      response.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
      response.setHeader('Cache-Control', 'private, no-store');
      await pipeline(Readable.from(file.content, { objectMode: false }), response, {
        signal: lifetime.signal,
      });
    } catch (error) {
      if (lifetime.signal.aborted) return;
      if (response.headersSent) {
        response.destroy();
        return;
      }
      throw error;
    } finally {
      response.off('close', disconnect);
    }
  }
  // #endregion
}
