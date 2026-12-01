import { InvalidLargestAttachmentsCursor } from '../../../../models/attachment/invalid-largest-attachments-cursor.model.js';
import type { LargestAttachmentPage } from '../../../../models/attachment/largest-attachment-page.model.js';
import type { RedactedLargestAttachment } from '../../../../models/attachment/redacted-largest-attachment.model.js';
import type { StoredAttachment } from '../../../../models/attachment/stored-attachment.model.js';
import { UnsealableLargestAttachmentsCursor } from '../../../../models/attachment/unsealable-largest-attachments-cursor.model.js';
import type { VisibleLargestAttachment } from '../../../../models/attachment/visible-largest-attachment.model.js';
import type { LargestAttachmentCursor } from '../../../../ports/outbound/crypto/attachment/largest-attachment-cursor.port.js';
import type { LargestAttachmentRegistry } from '../../../../ports/outbound/storage-service/attachment/largest-attachment-registry.port.js';
import type { ListLargestAttachmentsInput } from './list-largest-attachments.input.js';

/**
 * Builds a visible item member by member, so that a member storage-service adds later never
 * reaches the caller before the public contract declares it.
 */
function visible(record: StoredAttachment): VisibleLargestAttachment {
  return {
    redacted: false,
    id: record.id,
    taskKey: record.taskKey,
    fileName: record.fileName,
    contentType: record.contentType,
    sizeBytes: record.sizeBytes,
    authorUserId: record.authorUserId,
    uploadedAt: record.uploadedAt,
    version: record.version,
  };
}

/** Keeps only the size and upload date of an attachment of a task the caller cannot read. */
function redacted(record: StoredAttachment): RedactedLargestAttachment {
  return { redacted: true, sizeBytes: record.sizeBytes, uploadedAt: record.uploadedAt };
}

/**
 * Lists the largest attachments of the organization for a current owner or admin, redacting those
 * of tasks the caller cannot read now. Every record of the storage page is kept in its order, so
 * the page tells nothing beyond the sizes and dates the disclosure policy authorizes. The storage
 * cursor travels sealed for the organization and the operation.
 */
export class ListLargestAttachments {
  // #region Constructor
  /** Binds the live decisions and the cursor protection. */
  public constructor(
    private readonly registry: LargestAttachmentRegistry,
    private readonly cursors: LargestAttachmentCursor,
  ) {}
  // #endregion

  // #region Methods
  /**
   * Opens the cursor, checks the role, reads one storage page and redacts it with one visibility
   * decision for its distinct task keys. An empty page makes no visibility call.
   *
   * @throws {InvalidLargestAttachmentsCursor} A cursor not sealed for this organization.
   * @throws {UnsealableLargestAttachmentsCursor} A storage cursor outside the supported size.
   */
  public async execute(
    query: ListLargestAttachmentsInput,
    organizationId: string,
  ): Promise<LargestAttachmentPage> {
    let storageCursor: string | undefined;
    if (query.cursor !== undefined) {
      const opened = this.cursors.open(query.cursor, organizationId);
      if (opened === null) throw new InvalidLargestAttachmentsCursor();
      storageCursor = opened;
    }

    await this.registry.authorize();
    const page = await this.registry.list(storageCursor, query.limit);

    const taskKeys = [...new Set(page.items.map((record) => record.taskKey))];
    const readable: ReadonlySet<string> =
      taskKeys.length === 0 ? new Set() : await this.registry.visibleTaskKeys(taskKeys);

    let nextCursor: string | null = null;
    if (page.nextCursor !== null) {
      nextCursor = this.cursors.seal(page.nextCursor, organizationId);
      if (nextCursor === null) throw new UnsealableLargestAttachmentsCursor();
    }

    return {
      items: page.items.map((record) =>
        readable.has(record.taskKey) ? visible(record) : redacted(record),
      ),
      nextCursor,
    };
  }
  // #endregion
}
