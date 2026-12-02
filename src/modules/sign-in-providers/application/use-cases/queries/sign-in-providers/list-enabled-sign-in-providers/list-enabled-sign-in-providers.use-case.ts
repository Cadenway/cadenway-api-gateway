import type { EnabledSignInProviders } from '../../../../models/sign-in-providers/enabled-sign-in-providers.model.js';
import type { SignInProviderRegistry } from '../../../../ports/outbound/identity/sign-in-providers/sign-in-provider-registry.port.js';

/** Reads the social providers this deployment configures. */
export class ListEnabledSignInProviders {
  // #region Constructor
  /** Binds the sign-in providers of identity-service. */
  public constructor(private readonly registry: SignInProviderRegistry) {}
  // #endregion

  // #region Methods
  /** Reads the configured providers, in the order the screens show them. */
  public execute(): Promise<EnabledSignInProviders> {
    return this.registry.listEnabled();
  }
  // #endregion
}
