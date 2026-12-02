import type { Client } from '../../../../models/sign-in-providers/client.model.js';
import type { SignInProvider } from '../../../../models/sign-in-providers/sign-in-provider.model.js';

/** A link to remove from the account of the request. */
export interface UnlinkSignInProviderInput {
  // #region Properties
  /** Id of the account (a UUID), as the introspection returned it. */
  readonly userId: string;

  /** Id of the session (a UUID), whose recent authentication is checked. */
  readonly sessionId: string;

  /** The provider of the link, from the public path. */
  readonly provider: SignInProvider;

  /** The browser of the removal. */
  readonly client: Client;
  // #endregion
}
