import type { FinishDesktopHandoffSsoApprovalInput } from './finish-desktop-handoff-sso-approval.input.js';
import type { DesktopHandoffApproval } from '../../../../models/auth/desktop-handoff-approval.model.js';
import type { IdentityAuth } from '../../../../ports/outbound/identity/auth/identity-auth.port.js';

/**
 * Redeems the receipt of a desktop approval flow and records the approval of its challenge. identity-service consumes the receipt on every outcome.
 */
export class FinishDesktopHandoffSsoApproval {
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
  public execute(input: FinishDesktopHandoffSsoApprovalInput): Promise<DesktopHandoffApproval> {
    return this.identity.finishDesktopHandoffSsoApproval(input);
  }
  // #endregion
}
