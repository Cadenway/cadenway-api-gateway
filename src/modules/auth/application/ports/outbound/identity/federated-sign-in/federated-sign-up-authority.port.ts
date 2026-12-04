/** Identity operations for an explicitly accepted federated sign-up. */
export interface FederatedSignUpAuthority {
  // #region Methods
  /** Lists providers that can create a new account. */
  listEnabledSignUpProviders(): Promise<{
    readonly providers: readonly {
      readonly provider: 'google' | 'github' | 'microsoft' | 'gitlab';
    }[];
  }>;

  /** Starts a browser-bound provider sign-up. */
  startFederatedSignUp(request: {
    readonly provider: 'github';
    readonly acceptTerms: true;
    readonly language?: string;
    readonly rememberMe?: boolean;
  }): Promise<{
    readonly authorizationUrl: string;
    readonly browserBinding: string;
    readonly expiresAt: string;
  }>;
  // #endregion
}
