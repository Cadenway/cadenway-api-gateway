/**
 * Interface OrganizationDeletionRequest
 *
 * @description
 * A request to delete the current organization, once the gateway checked that the caller is the
 * owner and that the session authenticated recently.
 */
export interface OrganizationDeletionRequest {
  // #region Properties
  /** The name of the organization typed again; organization-service compares it. */
  readonly confirmationName: string;

  /** `Idempotency-Key` of the request, relayed unchanged. */
  readonly idempotencyKey: string;

  /** `If-Match` of the request, the version of the organization the owner saw, when sent. */
  readonly ifMatch?: string;
  // #endregion
}
