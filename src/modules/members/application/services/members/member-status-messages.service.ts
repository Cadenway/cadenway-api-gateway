import type { Member } from '../../models/members/member.model.js';
import type { AccountStatusMessage } from '../../models/status-messages/account-status-message.model.js';
import type { AccountStatusMessages } from '../../ports/outbound/identity-service/status-messages/account-status-messages.port.js';

/**
 * Class MemberStatusMessagesService
 *
 * @description
 * Adds the status message of each account to the members organization-service has just answered,
 * for the member reads (`GET` and `QUERY /v1/members`, `GET /v1/members/{memberId}`).
 *
 * Trust boundary: organization-service decides who is a member of the organization of the
 * request, and identity-service does not check it. The lookup therefore carries the `userId` of
 * those members only, never an account from any other source, and is skipped when there is no
 * member. A failure of the lookup rejects the read: no member is answered without its message.
 */
export class MemberStatusMessagesService {
  // #region Properties
  /**
   * Property statusMessages
   *
   * @description
   * The status messages of identity-service.
   *
   * @type {AccountStatusMessages}
   * @readonly
   */
  private readonly statusMessages: AccountStatusMessages;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Binds the outbound port of the status messages.
   *
   * @param {AccountStatusMessages} statusMessages - The status messages of identity-service.
   * @constructor
   */
  public constructor(statusMessages: AccountStatusMessages) {
    this.statusMessages = statusMessages;
  }
  // #endregion

  // #region Methods
  /**
   * Method attach
   *
   * @description
   * Reads the status messages of the accounts of `members` and copies each one into
   * `statusMessage` and `statusMessageVersion` of its member, matching the account without regard
   * to case. A member whose account identity-service omitted keeps both absent. The members keep
   * their order.
   *
   * @param {readonly Member[]} members - The members of one organization-service answer.
   * @returns {Promise<readonly Member[]>} The same members, with their status messages.
   * @throws {ProblemException} The failure of the lookup, unchanged.
   */
  public async attach(members: readonly Member[]): Promise<readonly Member[]> {
    if (members.length === 0) {
      return members;
    }
    const userIds: readonly string[] = [...new Set(members.map((member: Member) => member.userId))];
    const found: readonly AccountStatusMessage[] = await this.statusMessages.lookup(userIds);
    const byAccount: ReadonlyMap<string, AccountStatusMessage> = new Map(
      found.map((current: AccountStatusMessage) => [current.userId.toLowerCase(), current]),
    );
    return members.map((member: Member): Member => {
      const current: AccountStatusMessage | undefined = byAccount.get(member.userId.toLowerCase());
      return current === undefined
        ? member
        : {
            ...member,
            statusMessage: current.statusMessage,
            statusMessageVersion: current.version,
          };
    });
  }
  // #endregion
}
