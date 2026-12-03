/**
 * Interface SignUpInput
 *
 * @description
 * Gateway-owned data for Identity orchestration.
 */
export interface SignUpInput {
  // #region Properties
  /**
   * Property name
   *
   * @description
   * Display name supplied by the caller.
   *
   * @type {string}
   * @readonly
   */
  readonly name: string;

  /**
   * Property email
   *
   * @description
   * Address of the account.
   *
   * @type {string}
   * @readonly
   */
  readonly email: string;

  /**
   * Property password
   *
   * @description
   * Password supplied by the caller, kept out of logs.
   *
   * @type {string}
   * @readonly
   */
  readonly password: string;

  /**
   * Property acceptTerms
   *
   * @description
   * Whether the caller accepted the terms.
   *
   * @type {boolean}
   * @readonly
   */
  readonly acceptTerms: boolean;

  /**
   * Property language
   *
   * @description
   * BCP 47 tag the public request carried, forwarded unchanged; absent when the request had
   * none, so identity-service applies its own default. The gateway never chooses one.
   *
   * @type {string | undefined}
   * @readonly
   */
  readonly language?: string;
  // #endregion
}
