/** The account whose linked providers are read. */
export interface ListLinkedSignInProvidersInput {
  // #region Properties
  /** Id of the account (a UUID), as the introspection returned it. */
  readonly userId: string;
  // #endregion
}
