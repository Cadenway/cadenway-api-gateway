/**
 * Interface StatusMessage
 *
 * @description
 * The status message of an account as identity-service stored it ("Message de statut"). `icon`
 * and `clearAfter` are extensible values: a later contract may add pictograms or choices, which
 * the gateway passes on.
 */
export interface StatusMessage {
  // #region Properties
  /**
   * Property icon
   *
   * @description
   * Pictogram of the message.
   *
   * @type {string}
   * @readonly
   */
  readonly icon: string;

  /**
   * Property text
   *
   * @description
   * Stored text, trimmed by identity-service.
   *
   * @type {string}
   * @readonly
   */
  readonly text: string;

  /**
   * Property clearAfter
   *
   * @description
   * The expiry choice of the dialog ("Effacer après").
   *
   * @type {string}
   * @readonly
   */
  readonly clearAfter: string;

  /**
   * Property clearsAt
   *
   * @description
   * UTC instant from which the message no longer exists, computed by identity-service; `null` for
   * `never`.
   *
   * @type {string | null}
   * @readonly
   */
  readonly clearsAt: string | null;
  // #endregion
}
