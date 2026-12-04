import type { FederatedSignUpAuthority } from '../../../../ports/outbound/identity/federated-sign-in/federated-sign-up-authority.port.js';

/** Lists the configured providers able to create an account. */
export class ListEnabledSignUpProviders {
  // #region Constructor
  /** Receives the Identity authority. */
  public constructor(private readonly authority: FederatedSignUpAuthority) {}
  // #endregion

  // #region Methods
  /** Reads the provider list from Identity. */
  public execute(): ReturnType<FederatedSignUpAuthority['listEnabledSignUpProviders']> {
    return this.authority.listEnabledSignUpProviders();
  }
  // #endregion
}
