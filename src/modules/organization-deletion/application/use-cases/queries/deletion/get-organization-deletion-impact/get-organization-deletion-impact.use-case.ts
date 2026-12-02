import type { OrganizationContentCounts } from '../../../../models/impact/organization-content-counts.model.js';
import type { OrganizationDeletionImpactPart } from '../../../../models/impact/organization-deletion-impact-part.model.js';
import type { OrganizationDeletionImpact } from '../../../../models/impact/organization-deletion-impact.model.js';
import type { OrganizationStorage } from '../../../../ports/outbound/billing/organization-storage/organization-storage.port.js';
import type { OrganizationDeletionRegistry } from '../../../../ports/outbound/organization-service/organization-deletions/organization-deletion-registry.port.js';
import type { OrganizationContent } from '../../../../ports/outbound/task-service/organization-content/organization-content.port.js';

/**
 * Constant PART_DEADLINE_MS
 *
 * @description
 * How long a secondary part of the impact may take, in milliseconds (the default of the aggregate
 * policy): past it, the read is cancelled and the part is named in `partial`.
 *
 * @type {number}
 */
const PART_DEADLINE_MS: number = 800;

/**
 * Class GetOrganizationDeletionImpact
 *
 * @description
 * Composes what the deletion of the current organization removes, as the public contract orders
 * it:
 *
 * 1. organization-service checks the owner and counts the members and guests. It is the main
 *    part: its failure (`403 organization.role-forbidden`, `404 organization.not-found`, a route
 *    it does not serve yet) fails the impact, and nothing else is called, so that task-service
 *    and billing-service are reached only for the owner.
 * 2. Then, in parallel, task-service counts the spaces and tasks (`content`) and billing-service
 *    gives the bytes of attachments (`storage`), each within `PART_DEADLINE_MS`. A part that
 *    fails, whatever the error, or does not answer in time is `null` and named in `partial`.
 */
export class GetOrganizationDeletionImpact {
  // #region Constructor
  /**
   * Binds the sources of the impact.
   *
   * @param {OrganizationDeletionRegistry} registry - The members and guests, the main part.
   * @param {OrganizationContent} content - The spaces and tasks.
   * @param {OrganizationStorage} storage - The bytes of attachments.
   * @param {number} partDeadlineMs - Deadline of each secondary part; `PART_DEADLINE_MS` by
   * default.
   */
  public constructor(
    private readonly registry: OrganizationDeletionRegistry,
    private readonly content: OrganizationContent,
    private readonly storage: OrganizationStorage,
    private readonly partDeadlineMs: number = PART_DEADLINE_MS,
  ) {}
  // #endregion

  // #region Methods
  /**
   * Reads the members first, then the two secondary parts in parallel.
   *
   * @returns {Promise<OrganizationDeletionImpact>} The impact, with the missing parts named.
   * @throws {unknown} What organization-service threw: the impact fails as a whole.
   */
  public async execute(): Promise<OrganizationDeletionImpact> {
    const people = await this.registry.countMembers();
    const [content, storageBytes] = await Promise.all([
      this.readPart((signal) => this.content.countContent(signal)),
      this.readPart((signal) => this.storage.readAttachmentBytes(signal)),
    ]);
    const partial: OrganizationDeletionImpactPart[] = [];
    if (content === undefined) partial.push('content');
    if (storageBytes === undefined) partial.push('storage');
    return {
      members: people.members,
      guests: people.guests,
      spaces: content?.spaces ?? null,
      tasks: content?.tasks ?? null,
      storageBytes: storageBytes ?? null,
      partial,
    };
  }

  /**
   * Reads one secondary part within the deadline: any failure or a late answer gives `undefined`,
   * and a late read is cancelled.
   *
   * @param {(signal: AbortSignal) => Promise<TPart>} read - The read.
   * @returns {Promise<TPart | undefined>} The part, or `undefined` when it could not be read.
   */
  private async readPart<TPart extends OrganizationContentCounts | number>(
    read: (signal: AbortSignal) => Promise<TPart>,
  ): Promise<TPart | undefined> {
    const deadline = new AbortController();
    let expire = (): void => undefined;
    const expired = new Promise<undefined>((resolve) => {
      expire = () => {
        resolve(undefined);
      };
    });
    const timer = setTimeout(() => {
      deadline.abort();
      expire();
    }, this.partDeadlineMs);
    try {
      return await Promise.race([read(deadline.signal), expired]);
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  }
  // #endregion
}
