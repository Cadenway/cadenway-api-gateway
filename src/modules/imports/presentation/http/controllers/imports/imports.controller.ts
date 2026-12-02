import {
  CancelImportBody,
  CancelImportHeader,
  CancelImportParams,
  CancelImportResponse,
  CreateImportBody,
  CreateImportHeader,
  CreateImportResponse,
  GetImportParams,
  GetImportReportParams,
  GetImportResponse,
  ListImportsQueryParams,
  ListImportsResponse,
  RemapImportColumnsBody,
  RemapImportColumnsHeader,
  RemapImportColumnsParams,
  RemapImportColumnsResponse,
  StartImportBody,
  StartImportHeader,
  StartImportParams,
  StartImportResponse,
  StartImportUploadBody,
  StartImportUploadHeader,
  StartImportUploadResponse,
} from '@cadenway/contracts/validators/public/imports';
import { formatEtag, ZodValidationPipe } from '@cadenway/nest-common';
import {
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { z } from 'zod';

import { RequiredBody } from '../../../../../../presentation/http/mappers/request-body.mapper.js';
import { toRequestHeader } from '../../../../../../presentation/http/mappers/request-headers.mapper.js';
import { withOperationTitle } from '../../../../../../problems/public-problem.js';
import { conformBody } from '../../../../../../problems/upstream-answer.js';
import {
  relayUpstream,
  type AcceptedProblems,
} from '../../../../../../problems/upstream-problem.js';
import { CredentialGuard } from '../../../../../auth/public/credential/credential-guard.js';
import { RateLimitGuard } from '../../../../../rate-limit/public/requests/rate-limit-guard.js';
import type { ImportReport } from '../../../../application/models/imports/import-report.model.js';
import { CancelImport } from '../../../../application/use-cases/commands/imports/cancel-import/cancel-import.use-case.js';
import { CreateImport } from '../../../../application/use-cases/commands/imports/create-import/create-import.use-case.js';
import { RemapImportColumns } from '../../../../application/use-cases/commands/imports/remap-import-columns/remap-import-columns.use-case.js';
import { StartImportUpload } from '../../../../application/use-cases/commands/imports/start-import-upload/start-import-upload.use-case.js';
import { StartImport } from '../../../../application/use-cases/commands/imports/start-import/start-import.use-case.js';
import { GetImportReport } from '../../../../application/use-cases/queries/imports/get-import-report/get-import-report.use-case.js';
import { GetImport } from '../../../../application/use-cases/queries/imports/get-import/get-import.use-case.js';
import { ListImports } from '../../../../application/use-cases/queries/imports/list-imports/list-imports.use-case.js';

/** Name of the service whose answers the routes relay. */
const TASK_SERVICE = 'task-service';

/** Every import route is the caller's own, in the current organization, by session only. */
const SESSION_ONLY = [{ sessionCookie: [] }];

/** Client errors of the reservation and of its signing that `startImportUpload` relays. */
const UPLOAD: AcceptedProblems = {
  400: ['request.invalid'],
  403: ['organization.role-forbidden'],
  404: ['organization.not-found'],
  409: ['idempotency.request-in-progress', 'import.upload-limit-reached'],
  422: ['import.file-too-large', 'import.file-type-unsupported', 'idempotency.key-reused'],
};

/** Client errors `createImport` relays. */
const CREATE: AcceptedProblems = {
  400: ['request.invalid'],
  403: ['access.role-insufficient', 'organization.role-forbidden'],
  404: ['space.not-found', 'import.upload-not-found', 'organization.not-found'],
  409: ['idempotency.request-in-progress', 'import.upload-used', 'import.already-active'],
  422: ['idempotency.key-reused'],
};

/** Client errors `listImports` relays. */
const LIST: AcceptedProblems = {
  400: ['request.invalid'],
  404: ['organization.not-found'],
};

/** Client errors of every route on one import. */
const READ: AcceptedProblems = {
  400: ['request.invalid'],
  404: ['import.not-found', 'organization.not-found'],
};

/** Client errors `remapImportColumns` relays. */
const REMAP: AcceptedProblems = {
  ...READ,
  409: ['import.not-ready', 'import.already-started', 'import.ended'],
  412: ['request.version-mismatch'],
  422: ['import.mapping-invalid'],
};

/** Client errors `startImport` relays. */
const START: AcceptedProblems = {
  ...REMAP,
  403: ['access.role-insufficient', 'organization.role-forbidden'],
  422: ['import.mapping-invalid', 'import.member-invalid', 'import.status-hidden'],
};

/** Client errors `cancelImport` relays. */
const CANCEL: AcceptedProblems = {
  ...READ,
  409: ['import.not-cancellable'],
  412: ['request.version-mismatch'],
};

/** Client errors `getImportReport` relays, all answered before the first byte. */
const REPORT: AcceptedProblems = {
  ...READ,
  409: ['import.report-unavailable'],
};

/** The page query; an unknown parameter answers `400 request.invalid`, as the contract says. */
const LIST_QUERY = ListImportsQueryParams.strict();

/**
 * Runs the internal calls of a public import operation and, when they fail, throws the public
 * problem of `relayUpstream`: a client error only when its status and code are in `accepted`,
 * `503 upstream.*` otherwise, with `Retry-After` when the delay is known (a route task-service
 * does not serve yet), under the title the operation gives the code (`withOperationTitle`).
 */
async function relayImport<TResult>(
  response: Response,
  operationId: string,
  accepted: AcceptedProblems,
  call: () => Promise<TResult>,
): Promise<TResult> {
  try {
    return await relayUpstream(response, accepted, call);
  } catch (error) {
    throw withOperationTitle(operationId, error);
  }
}

/**
 * Function resume
 *
 * @description
 * The CSV bytes from the chunk already read: that chunk, then the rest of the iterator. Ending
 * early ends the iterator, which cancels the upstream body.
 *
 * @param {IteratorResult<Uint8Array>} first - The chunk read before the answer started.
 * @param {AsyncIterator<Uint8Array>} chunks - The rest of the body.
 * @returns {AsyncGenerator<Uint8Array>} Every chunk, in order.
 */
async function* resume(
  first: IteratorResult<Uint8Array>,
  chunks: AsyncIterator<Uint8Array>,
): AsyncGenerator<Uint8Array> {
  let finished = false;
  try {
    let current: IteratorResult<Uint8Array> = first;
    while (current.done !== true) {
      yield current.value;
      current = await chunks.next();
    }
    finished = true;
  } finally {
    if (!finished) await chunks.return?.();
  }
}

/**
 * Class ImportsController
 *
 * @description
 * The eight routes of `openapi/public/imports.yaml`. Session only: `CredentialGuard` answers a
 * personal API token `403 auth.api-token-not-accepted`, a session without a current organization
 * `403 organization.not-selected` (or `organization.mfa-required`) and a write from another site
 * `403 auth.csrf-rejected`, before any call; `If-Organization-Match` is checked next, then the
 * rate limit of the session. Each route counts as member activity. task-service decides and
 * keeps everything about an import; the gateway only coordinates the upload with Storage,
 * validates both sides against the contracts and translates the declared problems. Every answer,
 * errors included, carries `Cache-Control: private, no-store` (see `createGatewayApplication`),
 * but the signed upload, which carries `no-store`.
 */
@Controller('v1')
@UseGuards(CredentialGuard, RateLimitGuard)
export class ImportsController {
  // #region Constructor
  /** Binds the route use cases. */
  public constructor(
    @Inject(StartImportUpload) private readonly startUploadUseCase: StartImportUpload,
    @Inject(CreateImport) private readonly createUseCase: CreateImport,
    @Inject(ListImports) private readonly listUseCase: ListImports,
    @Inject(GetImport) private readonly getUseCase: GetImport,
    @Inject(RemapImportColumns) private readonly remapUseCase: RemapImportColumns,
    @Inject(StartImport) private readonly startUseCase: StartImport,
    @Inject(CancelImport) private readonly cancelUseCase: CancelImport,
    @Inject(GetImportReport) private readonly reportUseCase: GetImportReport,
  ) {}
  // #endregion

  // #region Methods
  /**
   * `POST /v1/import-uploads`: task-service reserves the upload, then Storage signs its transfer.
   * The signed URL and fields are never logged and the answer carries `no-store`.
   */
  @Post('import-uploads')
  @CredentialGuard.requires({
    operationId: 'startImportUpload',
    security: SESSION_ONLY,
    organization: true,
    organizationPrecondition: true,
  })
  public async startImportUpload(
    @RequiredBody(StartImportUploadBody) body: z.output<typeof StartImportUploadBody>,
    @Headers('idempotency-key') header: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof StartImportUploadResponse>> {
    const key = toRequestHeader(
      'Idempotency-Key',
      StartImportUploadHeader.shape['Idempotency-Key'],
      header,
    );
    const upload = conformBody(
      'storage-service',
      'startImportUpload',
      StartImportUploadResponse,
      await relayImport(response, 'startImportUpload', UPLOAD, () =>
        this.startUploadUseCase.execute(body, key),
      ),
    );
    response.setHeader('Location', `/v1/import-uploads/${upload.uploadId}`);
    response.setHeader('Cache-Control', 'no-store');
    return upload;
  }

  /** `POST /v1/imports`: creates the import in `analyzing`, with its `Location` and `ETag`. */
  @Post('imports')
  @CredentialGuard.requires({
    operationId: 'createImport',
    security: SESSION_ONLY,
    organization: true,
    organizationPrecondition: true,
  })
  public async createImport(
    @RequiredBody(CreateImportBody) body: z.output<typeof CreateImportBody>,
    @Headers('idempotency-key') header: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof CreateImportResponse>> {
    const key = toRequestHeader(
      'Idempotency-Key',
      CreateImportHeader.shape['Idempotency-Key'],
      header,
    );
    const created = conformBody(
      TASK_SERVICE,
      'createImport',
      CreateImportResponse,
      await relayImport(response, 'createImport', CREATE, () =>
        this.createUseCase.execute(body, key),
      ),
    );
    response.setHeader('Location', `/v1/imports/${created.id}`);
    response.setHeader('ETag', formatEtag(created.version));
    return created;
  }

  /** `GET /v1/imports`: one page of the caller's imports, newest first. */
  @Get('imports')
  @CredentialGuard.requires({
    operationId: 'listImports',
    security: SESSION_ONLY,
    organization: true,
    organizationPrecondition: true,
  })
  public async listImports(
    @Query(new ZodValidationPipe(LIST_QUERY)) query: z.output<typeof LIST_QUERY>,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof ListImportsResponse>> {
    return conformBody(
      TASK_SERVICE,
      'listImports',
      ListImportsResponse,
      await relayImport(response, 'listImports', LIST, () => this.listUseCase.execute(query)),
    );
  }

  /** `GET /v1/imports/{importId}`: the import and its `ETag`. */
  @Get('imports/:importId')
  @CredentialGuard.requires({
    operationId: 'getImport',
    security: SESSION_ONLY,
    organization: true,
    organizationPrecondition: true,
  })
  public async getImport(
    @Param(new ZodValidationPipe(GetImportParams)) params: z.output<typeof GetImportParams>,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof GetImportResponse>> {
    const found = conformBody(
      TASK_SERVICE,
      'getImport',
      GetImportResponse,
      await relayImport(response, 'getImport', READ, () =>
        this.getUseCase.execute(params.importId),
      ),
    );
    response.setHeader('ETag', formatEtag(found.version));
    return found;
  }

  /** `POST /v1/imports/{importId}/columns`: `202` with the import analyzing again, or unchanged. */
  @Post('imports/:importId/columns')
  @HttpCode(202)
  @CredentialGuard.requires({
    operationId: 'remapImportColumns',
    security: SESSION_ONLY,
    organization: true,
    organizationPrecondition: true,
  })
  public async remapImportColumns(
    @Param(new ZodValidationPipe(RemapImportColumnsParams))
    params: z.output<typeof RemapImportColumnsParams>,
    @RequiredBody(RemapImportColumnsBody) body: z.output<typeof RemapImportColumnsBody>,
    @Headers('if-match') header: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof RemapImportColumnsResponse>> {
    const ifMatch = toRequestHeader('If-Match', RemapImportColumnsHeader.shape['If-Match'], header);
    const remapped = conformBody(
      TASK_SERVICE,
      'remapImportColumns',
      RemapImportColumnsResponse,
      await relayImport(response, 'remapImportColumns', REMAP, () =>
        this.remapUseCase.execute(params.importId, body, ifMatch),
      ),
    );
    response.setHeader('ETag', formatEtag(remapped.version));
    return remapped;
  }

  /** `POST /v1/imports/{importId}/start`: `202` with the import queued, or as it is. */
  @Post('imports/:importId/start')
  @HttpCode(202)
  @CredentialGuard.requires({
    operationId: 'startImport',
    security: SESSION_ONLY,
    organization: true,
    organizationPrecondition: true,
  })
  public async startImport(
    @Param(new ZodValidationPipe(StartImportParams)) params: z.output<typeof StartImportParams>,
    @RequiredBody(StartImportBody) body: z.output<typeof StartImportBody>,
    @Headers('if-match') header: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof StartImportResponse>> {
    const ifMatch = toRequestHeader('If-Match', StartImportHeader.shape['If-Match'], header);
    const started = conformBody(
      TASK_SERVICE,
      'startImport',
      StartImportResponse,
      await relayImport(response, 'startImport', START, () =>
        this.startUseCase.execute(params.importId, body, ifMatch),
      ),
    );
    response.setHeader('ETag', formatEtag(started.version));
    return started;
  }

  /** `POST /v1/imports/{importId}/cancel`: `200` with the import cancelled. */
  @Post('imports/:importId/cancel')
  @HttpCode(200)
  @CredentialGuard.requires({
    operationId: 'cancelImport',
    security: SESSION_ONLY,
    organization: true,
    organizationPrecondition: true,
  })
  public async cancelImport(
    @Param(new ZodValidationPipe(CancelImportParams)) params: z.output<typeof CancelImportParams>,
    @RequiredBody(CancelImportBody) _body: z.output<typeof CancelImportBody>,
    @Headers('if-match') header: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<z.output<typeof CancelImportResponse>> {
    const ifMatch = toRequestHeader('If-Match', CancelImportHeader.shape['If-Match'], header);
    const cancelled = conformBody(
      TASK_SERVICE,
      'cancelImport',
      CancelImportResponse,
      await relayImport(response, 'cancelImport', CANCEL, () =>
        this.cancelUseCase.execute(params.importId, ifMatch),
      ),
    );
    response.setHeader('ETag', formatEtag(cancelled.version));
    return cancelled;
  }

  /**
   * `GET /v1/imports/{importId}/report`: streams the CSV task-service produces, with the
   * `Content-Disposition` it names. Every refusal comes before the first byte and is answered as
   * a problem; a failure once the file has started closes the connection, so that the browser
   * never keeps a truncated report. A client that goes away cancels the upstream body.
   */
  @Get('imports/:importId/report')
  @CredentialGuard.requires({
    operationId: 'getImportReport',
    security: SESSION_ONLY,
    organization: true,
    organizationPrecondition: true,
  })
  public async getImportReport(
    @Param(new ZodValidationPipe(GetImportReportParams))
    params: z.output<typeof GetImportReportParams>,
    @Res() response: Response,
  ): Promise<void> {
    const lifetime = new AbortController();
    const disconnect = (): void => {
      if (!response.writableFinished) lifetime.abort();
    };
    response.once('close', disconnect);
    let chunks: AsyncIterator<Uint8Array> | undefined;
    try {
      // The first chunk is read before the answer starts: a body that fails at once is still
      // answered as its problem, never as a reset connection.
      const opened = await relayImport(response, 'getImportReport', REPORT, async () => {
        const report: ImportReport = await this.reportUseCase.execute(
          params.importId,
          lifetime.signal,
        );
        const content = report.content[Symbol.asyncIterator]();
        chunks = content;
        return { report, content, first: await content.next() };
      });
      if (lifetime.signal.aborted) {
        void opened.content.return?.();
        return;
      }
      response.status(200);
      response.setHeader('Content-Type', 'text/csv; charset=utf-8');
      response.setHeader('Content-Disposition', opened.report.contentDisposition);
      response.setHeader('Cache-Control', 'private, no-store');
      await pipeline(
        Readable.from(resume(opened.first, opened.content), { objectMode: false }),
        response,
        { signal: lifetime.signal },
      );
    } catch (error) {
      void chunks?.return?.();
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
