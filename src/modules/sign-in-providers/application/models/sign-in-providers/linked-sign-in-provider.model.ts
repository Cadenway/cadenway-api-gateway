import type { SignInProvider } from './sign-in-provider.model.js';

/** A provider account linked to the account, as identity-service returns it. */
export interface LinkedSignInProvider {
  // #region Properties
  /** The provider of the link. */
  readonly provider: SignInProvider;

  /** Display label of the provider account (address or `@username`), `null` when none was given. */
  readonly accountLabel: string | null;

  /** Whether the provider is configured in this deployment. */
  readonly enabled: boolean;

  /** When the link was made, an ISO 8601 instant. */
  readonly linkedAt: string;

  /** Last federated sign-in through the link, `null` before the first. */
  readonly lastUsedAt: string | null;
  // #endregion
}
