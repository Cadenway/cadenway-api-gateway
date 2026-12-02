import type { LinkedSignInProvider } from './linked-sign-in-provider.model.js';

/** The card "Fournisseurs de connexion" of an account. */
export interface LinkedSignInProviders {
  // #region Properties
  /** The links of the account, at most one per provider, in the order of the contract. */
  readonly items: readonly LinkedSignInProvider[];

  /** Whether the account has a password. */
  readonly hasPassword: boolean;
  // #endregion
}
