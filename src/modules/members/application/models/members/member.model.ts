import type { StatusMessage } from '../status-messages/status-message.model.js';

/**
 * Interface Member
 *
 * @description
 * A member of the current organization, as organization-service answers it.
 */
export interface Member {
  // #region Properties
  /**
   * Property id
   *
   * @description
   * Id of the membership (a UUID), the `memberId` of the routes.
   *
   * @type {string}
   * @readonly
   */
  readonly id: string;

  /**
   * Property userId
   *
   * @description
   * Id of the account (a UUID).
   *
   * @type {string}
   * @readonly
   */
  readonly userId: string;

  /**
   * Property name
   *
   * @description
   * Full name of the account, from the user directory of organization-service.
   *
   * @type {string}
   * @readonly
   */
  readonly name: string;

  /**
   * Property email
   *
   * @description
   * Address of the account.
   *
   * @type {string}
   * @readonly
   */
  readonly email: string;

  /**
   * Property role
   *
   * @description
   * Role in the organization.
   *
   * @type {'owner' | 'admin' | 'member' | 'guest'}
   * @readonly
   */
  readonly role: 'owner' | 'admin' | 'member' | 'guest';

  /**
   * Property joinedAt
   *
   * @description
   * When the member joined, ISO 8601.
   *
   * @type {string}
   * @readonly
   */
  readonly joinedAt: string;

  /**
   * Property version
   *
   * @description
   * Version of the membership, also its entity tag.
   *
   * @type {number}
   * @readonly
   */
  readonly version: number;

  /**
   * Property twoStepVerificationEnabled
   *
   * @description
   * Whether the account of the member has two-step verification ("Deux étapes"), from the user
   * directory of organization-service; present when the caller is the owner or an admin, absent
   * otherwise.
   *
   * @type {boolean | undefined}
   * @readonly
   */
  readonly twoStepVerificationEnabled?: boolean;

  /**
   * Property lastActiveAt
   *
   * @description
   * Start of the last five-minute UTC window in which the member made a member activity request
   * to the organization ("Activité"), ISO 8601, from organization-service; `null` when none was
   * recorded. Present when the caller is the owner or an admin, absent otherwise.
   *
   * @type {string | null | undefined}
   * @readonly
   */
  readonly lastActiveAt?: string | null;

  /**
   * Property statusMessage
   *
   * @description
   * The current status message of the account of the member, from identity-service; `null` when
   * there is none or it expired. Present, with `statusMessageVersion`, on the member reads once
   * identity-service answered for the account; absent from a role change and for an account
   * identity-service omitted.
   *
   * @type {StatusMessage | null | undefined}
   * @readonly
   */
  readonly statusMessage?: StatusMessage | null;

  /**
   * Property statusMessageVersion
   *
   * @description
   * Version of the status message of the account, `0` before its first change; present exactly
   * when `statusMessage` is.
   *
   * @type {number | undefined}
   * @readonly
   */
  readonly statusMessageVersion?: number;
  // #endregion
}
