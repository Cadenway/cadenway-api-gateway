import type { StartDesktopHandoffSsoApprovalInput } from './start-desktop-handoff-sso-approval.input.js';
import type { SsoReauthenticationFlow } from '../../../../models/auth/sso-reauthentication-flow.model.js';
import type { IdentityAuth } from '../../../../ports/outbound/identity/auth/identity-auth.port.js';

/**
 * Starts the company SSO confirmation of a session for one desktop sign-in handoff. identity-service selects the SAML link, keeps the challenge in the flow and orders the desktop approval starts of the session.
 */
export class StartDesktopHandoffSsoApproval {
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
  /** Delegates to identity-service, which decides every check and every refusal. */
  public execute(input: StartDesktopHandoffSsoApprovalInput): Promise<SsoReauthenticationFlow> {
    return this.identity.startDesktopHandoffSsoApproval(input);
  }
  // #endregion
}
