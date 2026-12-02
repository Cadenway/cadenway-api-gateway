import type { OrganizationDeletionImpactPart } from './organization-deletion-impact-part.model.js';

/**
 * Interface OrganizationDeletionImpact
 *
 * @description
 * What the deletion of the current organization removes, composed by the gateway. The members and
 * guests come from organization-service, whose answer is required; a secondary part that could
 * not be read is `null` and named in `partial`.
 */
export interface OrganizationDeletionImpact {
  // #region Properties
  /** Members that take a seat and lose access. */
  readonly members: number;

  /** Guests who lose access. */
  readonly guests: number;

  /** Spaces removed, or `null` when `partial` names `content`. */
  readonly spaces: number | null;

  /** Tasks removed, or `null` when `partial` names `content`. */
  readonly tasks: number | null;

  /** Bytes of attachments removed, or `null` when `partial` names `storage`. */
  readonly storageBytes: number | null;

  /** The parts that could not be read, in the order `content`, `storage`. */
  readonly partial: readonly OrganizationDeletionImpactPart[];
  // #endregion
}
