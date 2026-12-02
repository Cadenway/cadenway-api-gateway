/** The file a caller declares before uploading it, as `StartImportUpload` of the contract. */
export interface ImportUploadDeclaration {
  // #region Properties
  /** Tool the file comes from: `trello`, `jira` or `csv`. */
  readonly source: string;

  /** File name as the person chose it; task-service trims it. */
  readonly fileName: string;

  /** Declared media type, `application/json` or `text/csv`. */
  readonly contentType: string;

  /** Exact declared length in bytes. */
  readonly sizeBytes: number;
  // #endregion
}
