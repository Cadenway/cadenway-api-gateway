import type { StartSsoReauthenticationInput } from './start-sso-reauthentication.input.js';
import type { SsoReauthenticationFlow } from '../../../../models/auth/sso-reauthentication-flow.model.js';
import type { IdentityAuth } from '../../../../ports/outbound/identity/auth/identity-auth.port.js';

/**
 * Starts the re-authentication of a session at the SAML identity provider of its account.
 * identity-service selects the SAML link, verifies its membership, orders the starts of the session
 * by their `attemptSequence` and decides every refusal.
 */
export class StartSsoReauthentication {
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
  /**
   * Starts the flow of the session identified by introspection, replacing its previous one unless
   * identity-service holds a newer start of the session.
   */
  public execute(input: StartSsoReauthenticationInput): Promise<SsoReauthenticationFlow> {
    return this.identity.startSsoReauthentication(input);
  }
  // #endregion
}
