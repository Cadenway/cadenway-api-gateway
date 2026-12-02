import type { UnlinkSignInProviderInput } from './unlink-sign-in-provider.input.js';
import type { SignInProviderRegistry } from '../../../../ports/outbound/identity/sign-in-providers/sign-in-provider-registry.port.js';

/** Removes the link of a provider from the account of the request. */
export class UnlinkSignInProvider {
  // #region Constructor
  /** Binds the sign-in providers of identity-service. */
  public constructor(private readonly registry: SignInProviderRegistry) {}
  // #endregion

  // #region Methods
  /** Removes the link; identity-service applies the last-method rule. */
  public execute(input: UnlinkSignInProviderInput): Promise<void> {
    return this.registry.unlink(input);
  }
  // #endregion
}
