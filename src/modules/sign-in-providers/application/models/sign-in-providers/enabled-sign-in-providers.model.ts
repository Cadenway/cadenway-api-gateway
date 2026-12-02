import type { SignInProvider } from './sign-in-provider.model.js';

/** The social providers this deployment configures, in the order the screens show them. */
export interface EnabledSignInProviders {
  // #region Properties
  /** The configured providers; empty when none is. */
  readonly providers: readonly { readonly provider: SignInProvider }[];
  // #endregion
}
