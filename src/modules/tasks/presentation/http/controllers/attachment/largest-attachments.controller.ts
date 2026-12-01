import {
  ListLargestAttachmentsQueryParams,
  ListLargestAttachmentsResponse,
} from '@cadenway/contracts/validators/public/attachments';
import { getOrganizationContext, ProblemException, ZodValidationPipe } from '@cadenway/nest-common';
import { Controller, Get, Inject, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';

import { conformBody, outsideContract } from '../../../../../../problems/upstream-answer.js';
import {
  relayProblems,
  type AcceptedProblems,
} from '../../../../../../problems/upstream-problem.js';
import { CredentialGuard } from '../../../../../auth/public/credential/credential-guard.js';
import { RateLimitGuard } from '../../../../../rate-limit/public/requests/rate-limit-guard.js';
import { InvalidLargestAttachmentsCursor } from '../../../../application/models/attachment/invalid-largest-attachments-cursor.model.js';
import type { LargestAttachmentPage } from '../../../../application/models/attachment/largest-attachment-page.model.js';
import { UnsealableLargestAttachmentsCursor } from '../../../../application/models/attachment/unsealable-largest-attachments-cursor.model.js';
import { ListLargestAttachments } from '../../../../application/use-cases/queries/attachment/list-largest-attachments/list-largest-attachments.use-case.js';

/** Called service named by the problems of an answer outside its contract. */
const STORAGE_SERVICE = 'storage-service';

/** Client errors `GET /v1/attachments/largest` answers as they are; any other is `503 upstream.failed`. */
const LARGEST: AcceptedProblems = {
  400: ['request.invalid'],
  403: ['organization.role-forbidden'],
  404: ['organization.not-found'],
};

/**
 * "Fichiers les plus volumineux" of Organization › Quotas: the largest attachments of the
 * organization for a current owner or admin, session only, those of tasks the caller cannot read
 * redacted to their size and upload date. Every answer, errors included, is
 * `Cache-Control: private, no-store` (set before the guards by the gateway application).
 */
@Controller('v1/attachments')
@UseGuards(CredentialGuard, RateLimitGuard)
export class LargestAttachmentsController {
  // #region Constructor
  /** Binds the listing use case. */
  public constructor(
    @Inject(ListLargestAttachments) private readonly listing: ListLargestAttachments,
  ) {}
  // #endregion

  // #region Methods
  /** Lists one page of the largest attachments, the redacted ones included, in storage order. */
  @Get('largest')
  @CredentialGuard.requires({
    operationId: 'listLargestAttachments',
    security: [{ sessionCookie: [] }],
    organization: true,
    organizationPrecondition: true,
  })
  public async list(
    @Query(new ZodValidationPipe(ListLargestAttachmentsQueryParams.strict()))
    query: z.output<typeof ListLargestAttachmentsQueryParams>,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof ListLargestAttachmentsResponse>> {
    const organizationId = getOrganizationContext()?.organizationId;
    if (!organizationId) {
      throw new Error('The largest attachments require a verified organization.');
    }
    let page: LargestAttachmentPage;
    try {
      page = await relayProblems(LARGEST, () =>
        this.listing.execute(
          query.cursor === undefined
            ? { limit: query.limit }
            : { cursor: query.cursor, limit: query.limit },
          organizationId,
        ),
      );
    } catch (error) {
      if (error instanceof InvalidLargestAttachmentsCursor) {
        throw new ProblemException({
          status: 400,
          code: 'request.invalid',
          detail: 'The request does not match its contract.',
          details: { issues: [{ in: 'query', path: 'cursor', code: 'invalid_cursor' }] },
        });
      }
      if (error instanceof UnsealableLargestAttachmentsCursor) {
        throw outsideContract(STORAGE_SERVICE, 'listLargestAttachmentsInternal', error.message);
      }
      throw error;
    }
    // The public validator closes the redacted item: a member it does not declare fails the
    // answer instead of disclosing it.
    const body = conformBody(
      STORAGE_SERVICE,
      'listLargestAttachments',
      ListLargestAttachmentsResponse,
      page,
    );
    response.setHeader('Cache-Control', 'private, no-store');
    return body;
  }
  // #endregion
}
