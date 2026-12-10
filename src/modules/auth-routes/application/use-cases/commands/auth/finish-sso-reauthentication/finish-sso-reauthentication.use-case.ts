import type { FinishSsoReauthenticationInput } from './finish-sso-reauthentication.input.js';
import type { RecentAuthentication } from '../../../../models/auth/recent-authentication.model.js';
import type { IdentityAuth } from '../../../../ports/outbound/identity/auth/identity-auth.port.js';

/**
 * Redeems the receipt of a re-authentication at the company SSO, which identity-service consumes
 * on every outcome, and opens the window of recent authentication of the session on success.
 */
export class FinishSsoReauthentication {
  // #region Properties
  /** Identity capability port. */
  private readonly identity: IdentityAuth;
  // #endregion

  // #region Constructor
  /** Binds the Identity capability port. */
  public constructor(identity: IdentityAuth) {
    this.identity = identity;
  }
  // #endregion

  // #region Methods
  /** Redeems the receipt, with the app code when the browser sent one. */
  public execute(input: FinishSsoReauthenticationInput): Promise<RecentAuthentication> {
    return this.identity.finishSsoReauthentication(input);
  }
  // #endregion
}
