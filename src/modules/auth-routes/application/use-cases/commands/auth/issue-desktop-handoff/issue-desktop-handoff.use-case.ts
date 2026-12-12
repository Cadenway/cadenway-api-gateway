import type { IssueDesktopHandoffInput } from './issue-desktop-handoff.input.js';
import type { DesktopHandoff } from '../../../../models/auth/desktop-handoff.model.js';
import type { IdentityAuth } from '../../../../ports/outbound/identity/auth/identity-auth.port.js';

/**
 * Issues a desktop sign-in handoff code with the approval the request names, which identity-service consumes. Never retried: a lost answer may hide a code stored and an approval consumed.
 */
export class IssueDesktopHandoff {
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
  public execute(input: IssueDesktopHandoffInput): Promise<DesktopHandoff> {
    return this.identity.issueDesktopHandoff(input);
  }
  // #endregion
}
