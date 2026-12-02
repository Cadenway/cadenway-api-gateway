/** The CSV report of a completed import, as task-service streams it. */
export interface ImportReport {
  // #region Properties
  /** `Content-Disposition` naming the file `import-<importId>.csv`, relayed unchanged. */
  readonly contentDisposition: string;

  /** The CSV bytes; ending the iteration early cancels the upstream body. */
  readonly content: AsyncIterable<Uint8Array>;
  // #endregion
}
