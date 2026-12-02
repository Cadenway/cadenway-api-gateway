import type { SignInProvider } from '../../../../models/sign-in-providers/sign-in-provider.model.js';

/** A link of a provider to start for the account and the session of the request. */
export interface StartSignInProviderLinkInput {
  // #region Properties
  /** Id of the account (a UUID), as the introspection returned it. */
  readonly userId: string;

  /** Id of the session (a UUID), whose recent authentication is checked and which owns the flow. */
  readonly sessionId: string;

  /** The provider to link. */
  readonly provider: SignInProvider;
  // #endregion
}
