import type { ApproveDesktopHandoffInput } from './approve-desktop-handoff.input.js';
import type { DesktopHandoffApproval } from '../../../../models/auth/desktop-handoff-approval.model.js';
import type { IdentityAuth } from '../../../../ports/outbound/identity/auth/identity-auth.port.js';

/**
 * Confirms the person of a session for one desktop sign-in handoff and records the approval of its challenge. identity-service checks the proof the account requires now, counts the attempts and lockouts of the re-authentication and opens no window of recent authentication.
 */
export class ApproveDesktopHandoff {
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
  public execute(input: ApproveDesktopHandoffInput): Promise<DesktopHandoffApproval> {
    return this.identity.approveDesktopHandoff(input);
  }
  // #endregion
}
