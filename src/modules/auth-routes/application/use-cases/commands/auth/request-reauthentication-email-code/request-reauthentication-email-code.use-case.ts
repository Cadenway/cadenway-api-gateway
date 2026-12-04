import type { ReauthenticationEmailCodeSent } from '../../../../models/auth/reauthentication-email-code-sent.model.js';
import type { IdentityAuth } from '../../../../ports/outbound/identity/auth/identity-auth.port.js';

/** Requests a one-time email confirmation code bound to the verified session. */
export class RequestReauthenticationEmailCode {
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
  /** Sends a code for the session identified by introspection. */
  public execute(sessionId: string): Promise<ReauthenticationEmailCodeSent> {
    return this.identity.requestReauthenticationEmailCode(sessionId);
  }
  // #endregion
}
