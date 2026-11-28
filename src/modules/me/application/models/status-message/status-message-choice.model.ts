/**
 * Interface StatusMessageChoice
 *
 * @description
 * The whole status message the dialog saves ("Enregistrer"), already checked against the public
 * contract; identity-service trims the text and computes when it is cleared.
 */
export interface StatusMessageChoice {
  // #region Properties
  /**
   * Property icon
   *
   * @description
   * Pictogram picked in the dialog, one of `StatusMessageIcon`.
   *
   * @type {string}
   * @readonly
   */
  readonly icon: string;

  /**
   * Property text
   *
   * @description
   * Text as typed ("Que faites-vous ?").
   *
   * @type {string}
   * @readonly
   */
  readonly text: string;

  /**
   * Property clearAfter
   *
   * @description
   * Expiry choice ("Effacer après"), one of `StatusMessageClearAfter`.
   *
   * @type {string}
   * @readonly
   */
  readonly clearAfter: string;
  // #endregion
}
