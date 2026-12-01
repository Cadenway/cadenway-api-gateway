/**
 * Interface OwnershipTransferAuthority
 *
 * @description
 * What the gateway knows of the caller before a request of transfer of ownership: the role and
 * the session the introspection returned.
 */
export interface OwnershipTransferAuthority {
  // #region Properties
  /** Role of the caller in the current organization, from the introspection. */
  readonly role: string | null;

  /** Id of the session of the request. */
  readonly sessionId: string;
  // #endregion
}
