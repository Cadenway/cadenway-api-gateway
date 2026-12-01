/**
 * Interface OwnershipTransferRequest
 *
 * @description
 * A request of transfer of ownership of the current organization, once the gateway checked that
 * the caller is the owner and that the session authenticated recently.
 */
export interface OwnershipTransferRequest {
  // #region Properties
  /** The membership of the proposed owner. */
  readonly memberId: string;

  /** `Idempotency-Key` of the request, relayed unchanged. */
  readonly idempotencyKey: string;

  /** `If-Match` of the request, the version of the organization the owner saw, when sent. */
  readonly ifMatch?: string;
  // #endregion
}
