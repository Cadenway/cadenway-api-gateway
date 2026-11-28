import type { CurrentStatusMessage } from '@cadenway/contracts/types/public/auth';
import {
  ClearStatusMessageHeader,
  SetStatusMessageBody,
  SetStatusMessageHeader,
} from '@cadenway/contracts/validators/public/auth';
import {
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Put,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { z } from 'zod';

import {
  relaySessionUpstream,
  type AcceptedProblems,
} from '../../../../../../problems/upstream-problem.js';
import { RequiredBody } from '../../../../../../presentation/http/mappers/request-body.mapper.js';
import { toRequestHeader } from '../../../../../../presentation/http/mappers/request-headers.mapper.js';
import {
  verifiedSessionOf,
  type RequestSession,
} from '../../../../../../presentation/http/session/request-session.js';
import { CredentialGuard } from '../../../../../auth/public/credential/credential-guard.js';
import { RateLimitGuard } from '../../../../../rate-limit/public/requests/rate-limit-guard.js';
import { GetStatusMessage } from '../../../../application/use-cases/queries/status-message/get-status-message/get-status-message.use-case.js';
import { SetStatusMessage } from '../../../../application/use-cases/commands/status-message/set-status-message/set-status-message.use-case.js';
import { ClearStatusMessage } from '../../../../application/use-cases/commands/status-message/clear-status-message/clear-status-message.use-case.js';
import { toCurrentStatusMessage } from '../../mappers/status-message/current-status-message.mapper.js';

import type { CurrentStatusMessage as InternalCurrentStatusMessage } from '../../../../application/models/status-message/current-status-message.model.js';
import type { StatusMessageCleared } from '../../../../application/models/status-message/status-message-cleared.model.js';

/**
 * Constant READ_PROBLEMS
 *
 * @description
 * Client errors of identity-service that `GET /v1/me/status-message` answers as they are: none.
 * The route declares no `400`, so any client error but the ended account is
 * `503 upstream.failed`.
 *
 * @type {AcceptedProblems}
 */
const READ_PROBLEMS: AcceptedProblems = {};

/**
 * Constant WRITE_PROBLEMS
 *
 * @description
 * Client errors of identity-service that `PUT` and `DELETE /v1/me/status-message` answer as they
 * are: an invalid request (a text over 80 UTF-16 code units, a malformed `If-Match`, both refused
 * by the gateway first) and a stale `If-Match`, with the current version in `details.version`.
 *
 * @type {AcceptedProblems}
 */
const WRITE_PROBLEMS: AcceptedProblems = {
  400: ['request.invalid'],
  412: ['request.version-mismatch'],
};

/**
 * Constant ENDED_ACCOUNT
 *
 * @description
 * The internal `404` code that ends the session for the applications
 * (`401 auth.session-expired`): the account of the session can no longer be read. The public
 * routes declare no `404`. An internal `404` with another code, such as the `http.not-found` of an
 * identity-service that does not serve these routes yet, stays `503 upstream.failed`.
 *
 * @type {readonly string[]}
 */
const ENDED_ACCOUNT: readonly string[] = ['user.not-found'];

/**
 * Function sessionOf
 *
 * @description
 * The verified session of a request of this controller.
 *
 * @param {Request} request - Incoming request.
 * @returns {RequestSession} The session `CredentialGuard` verified.
 * @throws {Error} When the request carries no verified session: the guard did not run.
 */
function sessionOf(request: Request): RequestSession {
  const session: RequestSession | undefined = verifiedSessionOf(request);
  if (session === undefined) {
    throw new Error('A route of /v1/me/status-message ran without a verified session.');
  }
  return session;
}

/**
 * Function disableConditionalRead
 *
 * @description
 * Removes `If-None-Match` and `If-Modified-Since` from a read before Express evaluates the
 * freshness of its answer, so that it never answers an undeclared `304`. The `ETag` is the
 * version of the status message, which an expiry does not move and which another account shares:
 * a `304` would keep an expired message, or another account's representation, in the client.
 *
 * @param {Request} request - Incoming read.
 */
function disableConditionalRead(request: Request): void {
  delete request.headers['if-none-match'];
  delete request.headers['if-modified-since'];
}

/**
 * Class StatusMessageController
 *
 * @description
 * The routes of `openapi/public/auth.yaml` under `/v1/me/status-message`: the personal status
 * message of the account ("Message de statut"). Session only: `CredentialGuard` introspects the
 * cookie first (`401 auth.session-required` without one, `401 auth.session-expired` once it
 * ended, `403 auth.api-token-not-accepted` for a personal API token, `403 auth.csrf-rejected` for
 * an unsafe request without an allowed `Origin`); `RateLimitGuard` counts the session. The
 * message is read or changed as that user, for the account the introspection returned, never an
 * id the request names.
 *
 * - `If-Match` is checked against the public pattern (`"<version>"`, `400 request.invalid`
 *   otherwise, before any call) and relayed to identity-service unchanged; identity-service
 *   compares it and answers `412 request.version-mismatch` with `details.version`.
 * - `ETag: "<version>"` comes from the `EtagInterceptor` of `@cadenway/nest-common` on the `200`
 *   of the read and of the save, and from identity-service, relayed as is, on the `204` of the
 *   clear. `Cache-Control: no-store` comes from `MeRoutesModule`. The read drops
 *   `If-None-Match` and `If-Modified-Since`, so it never answers `304`.
 * - An account identity-service no longer finds answers `401 auth.session-expired`; any other
 *   client error it is not declared for is `503 upstream.failed`.
 * - The text of a message is never logged.
 */
@Controller('v1/me/status-message')
@UseGuards(CredentialGuard, RateLimitGuard)
export class StatusMessageController {
  // #region Properties
  /**
   * Property reads
   *
   * @description
   * Reads the status message of the account.
   *
   * @type {GetStatusMessage}
   * @readonly
   */
  private readonly reads: GetStatusMessage;

  /**
   * Property saves
   *
   * @description
   * Replaces the status message of the account.
   *
   * @type {SetStatusMessage}
   * @readonly
   */
  private readonly saves: SetStatusMessage;

  /**
   * Property clears
   *
   * @description
   * Removes the status message of the account.
   *
   * @type {ClearStatusMessage}
   * @readonly
   */
  private readonly clears: ClearStatusMessage;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Receives the use cases of the status message.
   *
   * @param {GetStatusMessage} reads - Reads the status message.
   * @param {SetStatusMessage} saves - Replaces the status message.
   * @param {ClearStatusMessage} clears - Removes the status message.
   * @constructor
   */
  public constructor(
    @Inject(GetStatusMessage) reads: GetStatusMessage,
    @Inject(SetStatusMessage) saves: SetStatusMessage,
    @Inject(ClearStatusMessage) clears: ClearStatusMessage,
  ) {
    this.reads = reads;
    this.saves = saves;
    this.clears = clears;
  }
  // #endregion

  // #region Methods
  /**
   * Method getStatusMessage
   *
   * @description
   * `GET /v1/me/status-message`: the current message, `null` when there is none or it expired,
   * and its version, also as `ETag`. A conditional read is answered in full, never `304`: the
   * contract declares none, and the version does not move when the message expires.
   *
   * @param {Request} request - Request, for its verified session.
   * @param {Response} response - Response, for `Retry-After`.
   * @returns {Promise<CurrentStatusMessage>} The current message and its version.
   */
  @Get()
  @CredentialGuard.requires({
    operationId: 'getStatusMessage',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  public async getStatusMessage(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<CurrentStatusMessage> {
    disableConditionalRead(request);
    const session: RequestSession = sessionOf(request);
    const current: InternalCurrentStatusMessage = await relaySessionUpstream(
      response,
      READ_PROBLEMS,
      () => this.reads.execute(session.userId),
      ENDED_ACCOUNT,
    );
    return toCurrentStatusMessage(current);
  }

  /**
   * Method setStatusMessage
   *
   * @description
   * `PUT /v1/me/status-message`: replaces the whole message, relaying `If-Match` unchanged.
   * `200` with the stored message and its version, also as `ETag`.
   *
   * @param {z.output<typeof SetStatusMessageBody>} body - The whole message, strictly checked.
   * @param {string | undefined} header - `If-Match` of the request.
   * @param {Request} request - Request, for its verified session.
   * @param {Response} response - Response, for `Retry-After`.
   * @returns {Promise<CurrentStatusMessage>} The stored message and its version.
   */
  @Put()
  @CredentialGuard.requires({
    operationId: 'setStatusMessage',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  public async setStatusMessage(
    @RequiredBody(SetStatusMessageBody) body: z.output<typeof SetStatusMessageBody>,
    @Headers('if-match') header: string | undefined,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<CurrentStatusMessage> {
    const ifMatch: string | undefined = toRequestHeader(
      'If-Match',
      SetStatusMessageHeader.shape['If-Match'],
      header,
    );
    const session: RequestSession = sessionOf(request);
    const saved: InternalCurrentStatusMessage = await relaySessionUpstream(
      response,
      WRITE_PROBLEMS,
      () =>
        this.saves.execute({
          userId: session.userId,
          message: { icon: body.icon, text: body.text, clearAfter: body.clearAfter },
          ifMatch,
        }),
      ENDED_ACCOUNT,
    );
    return toCurrentStatusMessage(saved);
  }

  /**
   * Method clearStatusMessage
   *
   * @description
   * `DELETE /v1/me/status-message`: removes the message, relaying `If-Match` unchanged. `204`,
   * also when there is none, with the `ETag` of identity-service, the version after the clear.
   *
   * @param {string | undefined} header - `If-Match` of the request.
   * @param {Request} request - Request, for its verified session.
   * @param {Response} response - Response, for `ETag` and `Retry-After`.
   * @returns {Promise<void>} Nothing: the answer has no body.
   */
  @Delete()
  @HttpCode(204)
  @CredentialGuard.requires({
    operationId: 'clearStatusMessage',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  public async clearStatusMessage(
    @Headers('if-match') header: string | undefined,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const ifMatch: string | undefined = toRequestHeader(
      'If-Match',
      ClearStatusMessageHeader.shape['If-Match'],
      header,
    );
    const session: RequestSession = sessionOf(request);
    const cleared: StatusMessageCleared = await relaySessionUpstream(
      response,
      WRITE_PROBLEMS,
      () => this.clears.execute({ userId: session.userId, ifMatch }),
      ENDED_ACCOUNT,
    );
    response.setHeader('ETag', cleared.etag);
  }
  // #endregion
}
