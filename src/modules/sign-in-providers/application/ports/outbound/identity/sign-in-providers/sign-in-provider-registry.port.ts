import type { EnabledSignInProviders } from '../../../../models/sign-in-providers/enabled-sign-in-providers.model.js';
import type { LinkFlow } from '../../../../models/sign-in-providers/link-flow.model.js';
import type { LinkedSignInProvider } from '../../../../models/sign-in-providers/linked-sign-in-provider.model.js';
import type { LinkedSignInProviders } from '../../../../models/sign-in-providers/linked-sign-in-providers.model.js';
import type { FinishSignInProviderLinkInput } from '../../../../use-cases/commands/sign-in-providers/finish-sign-in-provider-link/finish-sign-in-provider-link.input.js';
import type { StartSignInProviderLinkInput } from '../../../../use-cases/commands/sign-in-providers/start-sign-in-provider-link/start-sign-in-provider-link.input.js';
import type { UnlinkSignInProviderInput } from '../../../../use-cases/commands/sign-in-providers/unlink-sign-in-provider/unlink-sign-in-provider.input.js';
import type { ListLinkedSignInProvidersInput } from '../../../../use-cases/queries/sign-in-providers/list-linked-sign-in-providers/list-linked-sign-in-providers.input.js';

/**
 * Outgoing port of the routes of the tag `sign-in-providers`: the sign-in providers of
 * identity-service, which owns the provider configuration, the links and every rule about them
 * (the checks of the link start, the last-method rule of the removal).
 *
 * Every method resolves with a response that matched the internal contract, and rejects with a
 * `ProblemException`: a client error of identity-service with its `code` and `details`
 * (`404 session.not-found` or `404 user.not-found` when the session or the account of the request
 * can no longer be used), or `503 upstream.*`, `upstream.unavailable` with a retry delay included
 * while identity-service does not serve these routes yet.
 */
export interface SignInProviderRegistry {
  // #region Methods
  /** `GET /internal/v1/auth/sign-in-providers`, for nobody yet. */
  listEnabled(): Promise<EnabledSignInProviders>;

  /** `GET /internal/v1/users/{userId}/sign-in-providers`. */
  listLinked(input: ListLinkedSignInProvidersInput): Promise<LinkedSignInProviders>;

  /**
   * `POST /internal/v1/users/{userId}/sign-in-providers/linking`. Rejects with
   * `409 auth.provider-not-enabled`, `409 auth.provider-already-linked`, then
   * `403 auth.reauthentication-required`.
   */
  startLink(input: StartSignInProviderLinkInput): Promise<LinkFlow>;

  /**
   * `POST /internal/v1/users/{userId}/sign-in-providers/linking/finish`. Rejects with the `422`
   * refusals of the receipt and the `409` conflicts of the link.
   */
  finishLink(input: FinishSignInProviderLinkInput): Promise<LinkedSignInProvider>;

  /**
   * `POST /internal/v1/users/{userId}/sign-in-providers/{provider}/unlink`. Rejects with
   * `404 sign-in-provider.not-found`, `403 auth.reauthentication-required`, then
   * `409 auth.last-sign-in-method`.
   */
  unlink(input: UnlinkSignInProviderInput): Promise<void>;
  // #endregion
}
