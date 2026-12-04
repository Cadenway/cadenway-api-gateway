import type { FederatedSignUpAuthority } from '../../../../ports/outbound/identity/federated-sign-in/federated-sign-up-authority.port.js';

/** Starts a browser-bound federated sign-up. */
export class StartFederatedSignUp {
  // #region Constructor
  /** Receives the Identity authority. */
  public constructor(private readonly authority: FederatedSignUpAuthority) {}
  // #endregion

  // #region Methods
  /** Delegates the validated request to Identity. */
  public execute(
    request: Parameters<FederatedSignUpAuthority['startFederatedSignUp']>[0],
  ): ReturnType<FederatedSignUpAuthority['startFederatedSignUp']> {
    return this.authority.startFederatedSignUp(request);
  }
  // #endregion
}
