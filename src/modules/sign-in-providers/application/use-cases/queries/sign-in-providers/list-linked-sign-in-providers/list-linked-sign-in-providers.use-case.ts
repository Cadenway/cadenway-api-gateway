import type { ListLinkedSignInProvidersInput } from './list-linked-sign-in-providers.input.js';
import type { LinkedSignInProviders } from '../../../../models/sign-in-providers/linked-sign-in-providers.model.js';
import type { SignInProviderRegistry } from '../../../../ports/outbound/identity/sign-in-providers/sign-in-provider-registry.port.js';

/** Reads the provider accounts linked to the account of the request. */
export class ListLinkedSignInProviders {
  // #region Constructor
  /** Binds the sign-in providers of identity-service. */
  public constructor(private readonly registry: SignInProviderRegistry) {}
  // #endregion

  // #region Methods
  /** Reads the links of the account and whether it has a password. */
  public execute(input: ListLinkedSignInProvidersInput): Promise<LinkedSignInProviders> {
    return this.registry.listLinked(input);
  }
  // #endregion
}
