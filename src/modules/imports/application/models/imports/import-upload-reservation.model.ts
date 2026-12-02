/** The upload task-service reserved for the actor: the declaration Storage signs, and its expiry. */
export interface ImportUploadReservation {
  // #region Properties
  /** Upload id task-service allocated, also the id of the Storage source. */
  readonly uploadId: string;

  /** File name as task-service kept it, trimmed. */
  readonly fileName: string;

  /** Declared media type, `application/json` or `text/csv`. */
  readonly contentType: string;

  /** Exact declared length in bytes. */
  readonly sizeBytes: number;

  /** Exclusive expiry of the transfer, an ISO 8601 instant. */
  readonly expiresAt: string;
  // #endregion
}
