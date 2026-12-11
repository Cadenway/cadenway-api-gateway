import type { RedeemDesktopHandoffInput } from './redeem-desktop-handoff.input.js';
import type { SessionIssued } from '../../../../models/auth/session-issued.model.js';
import type { IdentityAuth } from '../../../../ports/outbound/identity/auth/identity-auth.port.js';

/**
 * Redeems a desktop sign-in handoff code with its verifier and opens a persistent session for the desktop window. identity-service consumes the code on receipt, whatever the outcome; never retried.
 */
export class RedeemDesktopHandoff {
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
  public execute(input: RedeemDesktopHandoffInput): Promise<SessionIssued> {
    return this.identity.redeemDesktopHandoff(input);
  }
  // #endregion
}
