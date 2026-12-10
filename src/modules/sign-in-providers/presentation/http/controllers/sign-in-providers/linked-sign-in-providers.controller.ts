import type {
  FederatedAuthorization,
  LinkedSignInProvider,
  LinkedSignInProviders,
} from '@cadenway/contracts/types/public/auth';
import {
  FinishSignInProviderLinkBody,
  StartSignInProviderLinkBody,
  UnlinkSignInProviderParams,
} from '@cadenway/contracts/validators/public/auth';
import { CONFIG, ZodValidationPipe, type ProblemException } from '@cadenway/nest-common';
import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import type { z } from 'zod';

import { browserClient } from '../../../../../../presentation/http/mappers/browser-client.mapper.js';
import {
  RequiredBody,
  toRequiredBody,
} from '../../../../../../presentation/http/mappers/request-body.mapper.js';
import {
  verifiedSessionOf,
  type RequestSession,
} from '../../../../../../presentation/http/session/request-session.js';
import { publicProblem } from '../../../../../../problems/public-problem.js';
import {
  relaySessionUpstream,
  type AcceptedProblems,
} from '../../../../../../problems/upstream-problem.js';
import { CredentialGuard } from '../../../../../auth/public/credential/credential-guard.js';
import {
  CLEARED_FEDERATED_RECEIPT_COOKIE,
  federatedFlowCookie,
  readFederatedReceipt,
} from '../../../../../../presentation/http/session/federated-cookies.js';
import { RateLimitGuard } from '../../../../../rate-limit/public/requests/rate-limit-guard.js';
import type { LinkedSignInProvider as InternalLinked } from '../../../../application/models/sign-in-providers/linked-sign-in-provider.model.js';
import { FinishSignInProviderLink } from '../../../../application/use-cases/commands/sign-in-providers/finish-sign-in-provider-link/finish-sign-in-provider-link.use-case.js';
import { StartSignInProviderLink } from '../../../../application/use-cases/commands/sign-in-providers/start-sign-in-provider-link/start-sign-in-provider-link.use-case.js';
import { UnlinkSignInProvider } from '../../../../application/use-cases/commands/sign-in-providers/unlink-sign-in-provider/unlink-sign-in-provider.use-case.js';
import { ListLinkedSignInProviders } from '../../../../application/use-cases/queries/sign-in-providers/list-linked-sign-in-providers/list-linked-sign-in-providers.use-case.js';
import {
  toLinkedSignInProvider,
  toLinkedSignInProviders,
} from '../../mappers/sign-in-providers/sign-in-providers.mapper.js';

/** The `403` of the start and of the removal without a recent authentication, with `details.methods`. */
const REAUTHENTICATION_REQUIRED: readonly string[] = ['auth.reauthentication-required'];

/**
 * Client errors of identity-service the link start answers as they are, in the order it checks
 * them (`SignInProviderLinkNotStartable`, then the recent authentication). The internal body holds
 * the introspected session and the provider the public contract already validated, so an internal
 * `400` is a defect, answered `503 upstream.failed`.
 */
const START_PROBLEMS: AcceptedProblems = {
  403: REAUTHENTICATION_REQUIRED,
  409: ['auth.provider-not-enabled', 'auth.provider-already-linked'],
};

/**
 * Client errors of identity-service the link finish answers as they are, with `details.provider`
 * (`SignInProviderLinkConflict`, `SignInProviderLinkRefused`). No recent authentication: the start
 * required it.
 */
const FINISH_PROBLEMS: AcceptedProblems = {
  409: [
    'auth.provider-account-linked-elsewhere',
    'auth.provider-already-linked',
    'auth.provider-not-enabled',
  ],
  422: ['auth.provider-link-expired', 'auth.provider-link-cancelled', 'auth.provider-link-failed'],
};

/**
 * Client errors of identity-service the removal answers as they are, in the order it checks them:
 * no link of the provider, the recent authentication, then the last sign-in method.
 */
const UNLINK_PROBLEMS: AcceptedProblems = {
  403: REAUTHENTICATION_REQUIRED,
  404: ['sign-in-provider.not-found'],
  409: ['auth.last-sign-in-method'],
};

/**
 * The internal `404` codes that end the session for the applications (`401 auth.session-expired`):
 * the session of the request is no longer an open session of the user, or the account can no
 * longer be read. The public routes declare no such `404`.
 */
const ENDED_SESSION: readonly string[] = ['session.not-found', 'user.not-found'];

/** Public path of the links, for the `Location` of a link made. */
const LINKS_PATH: string = '/v1/me/sign-in-providers';

/** The verified session of a request of this controller; the guard always attaches one. */
function sessionOf(request: Request): RequestSession {
  const session: RequestSession | undefined = verifiedSessionOf(request);
  if (session === undefined) {
    throw new Error('A route of /v1/me/sign-in-providers ran without a verified session.');
  }
  return session;
}

/** `503 upstream.unavailable` for identity-service: linking is not configured on this gateway. */
function linkingUnavailable(): ProblemException {
  return publicProblem({
    status: 503,
    code: 'upstream.unavailable',
    details: { service: 'identity-service' },
  });
}

/**
 * The routes of the tag `sign-in-providers` under `/v1/me/sign-in-providers`: the card
 * "Fournisseurs de connexion" of the account, the start and the finish of a link, and the removal
 * of one.
 *
 * - Session only: `CredentialGuard` introspects the cookie first (`401`), answers a personal API
 *   token `403 auth.api-token-not-accepted` and an unsafe request without an allowed `Origin` (and
 *   `Content-Type: application/json` for a body) `403 auth.csrf-rejected`; `RateLimitGuard` counts
 *   the session. No route acts on an organization: none is a member activity request.
 * - Every call is made as the user and for the session the introspection returned, never ids the
 *   request names, without an organization in the internal token.
 * - identity-service decides everything: the providers configured, the recent authentication, the
 *   conflicts and the last sign-in method. Its codes are relayed with the English titles of the
 *   public contract; `404 session.not-found` and `404 user.not-found` mean the session ended after
 *   its introspection (`401 auth.session-expired`). While identity-service does not serve these
 *   routes yet, they answer `503 upstream.unavailable` with `Retry-After`.
 * - The link flow uses the cookies of the federated sign-in: the start sets the browser binding in
 *   `__Host-cw_federated_flow` and clears any receipt; the shared provider callback redirects a
 *   receipt of intent `link` to `FEDERATED_LINK_CONTINUATION_URL`; the finish reads
 *   `__Host-cw_federated_receipt` and clears it on every outcome. Neither the binding nor the
 *   receipt is ever copied into JSON or logged.
 */
@Controller('v1/me/sign-in-providers')
@UseGuards(CredentialGuard, RateLimitGuard)
export class LinkedSignInProvidersController {
  // #region Constructor
  /** Receives the use cases of the routes and the validated configuration. */
  public constructor(
    @Inject(ListLinkedSignInProviders) private readonly listing: ListLinkedSignInProviders,
    @Inject(StartSignInProviderLink) private readonly starting: StartSignInProviderLink,
    @Inject(FinishSignInProviderLink) private readonly finishing: FinishSignInProviderLink,
    @Inject(UnlinkSignInProvider) private readonly unlinking: UnlinkSignInProvider,
    @Inject(CONFIG)
    private readonly config: { readonly FEDERATED_LINK_CONTINUATION_URL?: string | undefined },
  ) {}
  // #endregion

  // #region Methods
  /** `GET /v1/me/sign-in-providers`: the links of the account and whether it has a password. */
  @Get()
  @CredentialGuard.requires({
    operationId: 'listLinkedSignInProviders',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  public async listLinkedSignInProviders(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LinkedSignInProviders> {
    const session: RequestSession = sessionOf(request);
    return toLinkedSignInProviders(
      await relaySessionUpstream(
        response,
        {},
        () => this.listing.execute({ userId: session.userId }),
        ENDED_SESSION,
      ),
    );
  }

  /**
   * `POST /v1/me/sign-in-providers/linking`: starts the federated flow of the provider with the
   * intent of linking it, and returns the authorization URL. Fails closed, before any flow is
   * created, while the link continuation is not configured.
   */
  @Post('linking')
  @HttpCode(200)
  @CredentialGuard.requires({
    operationId: 'startSignInProviderLink',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  public async startSignInProviderLink(
    @RequiredBody(StartSignInProviderLinkBody) body: z.output<typeof StartSignInProviderLinkBody>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<FederatedAuthorization> {
    const session: RequestSession = sessionOf(request);
    if (this.config.FEDERATED_LINK_CONTINUATION_URL === undefined) throw linkingUnavailable();
    const flow = await relaySessionUpstream(
      response,
      START_PROBLEMS,
      () =>
        this.starting.execute({
          userId: session.userId,
          sessionId: session.sessionId,
          provider: body.provider,
        }),
      ENDED_SESSION,
    );
    response.setHeader('Set-Cookie', [
      federatedFlowCookie(flow.browserBinding, flow.expiresAt, 'oauth'),
      CLEARED_FEDERATED_RECEIPT_COOKIE,
    ]);
    return { authorizationUrl: flow.authorizationUrl };
  }

  /**
   * `POST /v1/me/sign-in-providers/linking/finish`: redeems the receipt of the continuation cookie
   * for this session and answers `201` with the link and its `Location`. No receipt answers
   * `422 auth.provider-link-expired` without calling identity-service. The receipt cookie is
   * cleared on every outcome (see `SignInProvidersModule` for the outcomes before this handler).
   */
  @Post('linking/finish')
  @HttpCode(201)
  @CredentialGuard.requires({
    operationId: 'finishSignInProviderLink',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  public async finishSignInProviderLink(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<LinkedSignInProvider> {
    response.setHeader('Set-Cookie', CLEARED_FEDERATED_RECEIPT_COOKIE);
    toRequiredBody(request, FinishSignInProviderLinkBody);
    const session: RequestSession = sessionOf(request);
    const receipt: string | undefined = readFederatedReceipt(request);
    if (receipt === undefined) {
      throw publicProblem({ status: 422, code: 'auth.provider-link-expired' });
    }
    const link: InternalLinked = await relaySessionUpstream(
      response,
      FINISH_PROBLEMS,
      () =>
        this.finishing.execute({
          userId: session.userId,
          sessionId: session.sessionId,
          receipt,
          client: browserClient(request),
        }),
      ENDED_SESSION,
    );
    response.setHeader('Location', `${LINKS_PATH}/${link.provider}`);
    return toLinkedSignInProvider(link);
  }

  /** `DELETE /v1/me/sign-in-providers/{provider}`: removes the link of the provider, `204`. */
  @Delete(':provider')
  @HttpCode(204)
  @CredentialGuard.requires({
    operationId: 'unlinkSignInProvider',
    security: [{ sessionCookie: [] }],
    organization: false,
  })
  public async unlinkSignInProvider(
    @Param(new ZodValidationPipe(UnlinkSignInProviderParams))
    params: z.output<typeof UnlinkSignInProviderParams>,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const session: RequestSession = sessionOf(request);
    await relaySessionUpstream(
      response,
      UNLINK_PROBLEMS,
      () =>
        this.unlinking.execute({
          userId: session.userId,
          sessionId: session.sessionId,
          provider: params.provider,
          client: browserClient(request),
        }),
      ENDED_SESSION,
    );
  }
  // #endregion
}
