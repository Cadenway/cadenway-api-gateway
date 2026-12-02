import type { FinishSignInProviderLinkInput } from './finish-sign-in-provider-link.input.js';
import type { LinkedSignInProvider } from '../../../../models/sign-in-providers/linked-sign-in-provider.model.js';
import type { SignInProviderRegistry } from '../../../../ports/outbound/identity/sign-in-providers/sign-in-provider-registry.port.js';

/** Redeems a link receipt and links the verified provider account to the account of the request. */
export class FinishSignInProviderLink {
  // #region Constructor
  /** Binds the sign-in providers of identity-service. */
  public constructor(private readonly registry: SignInProviderRegistry) {}
  // #endregion

  // #region Methods
  /** Redeems the receipt once; identity-service decides the outcome. */
  public execute(input: FinishSignInProviderLinkInput): Promise<LinkedSignInProvider> {
    return this.registry.finishLink(input);
  }
  // #endregion
}
