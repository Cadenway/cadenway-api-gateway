import type { StartSignInProviderLinkInput } from './start-sign-in-provider-link.input.js';
import type { LinkFlow } from '../../../../models/sign-in-providers/link-flow.model.js';
import type { SignInProviderRegistry } from '../../../../ports/outbound/identity/sign-in-providers/sign-in-provider-registry.port.js';

/** Starts a federated flow that links a provider to the account of the request. */
export class StartSignInProviderLink {
  // #region Constructor
  /** Binds the sign-in providers of identity-service. */
  public constructor(private readonly registry: SignInProviderRegistry) {}
  // #endregion

  // #region Methods
  /** Starts the flow, bound to the session; a new flow replaces the previous one. */
  public execute(input: StartSignInProviderLinkInput): Promise<LinkFlow> {
    return this.registry.startLink(input);
  }
  // #endregion
}
