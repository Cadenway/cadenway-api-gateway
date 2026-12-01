import type { Member } from '../../../../models/members/member.model.js';
import type { MemberDirectory } from '../../../../ports/outbound/organization-service/members/member-directory.port.js';
import type { MemberStatusMessagesService } from '../../../../services/members/member-status-messages.service.js';

/**
 * Class GetMember
 *
 * @description
 * Reads one member of the current organization through organization-service, then the status
 * message of its account from identity-service.
 */
export class GetMember {
  // #region Properties
  /**
   * Property directory
   *
   * @description
   * The members of organization-service.
   *
   * @type {MemberDirectory}
   * @readonly
   */
  private readonly directory: MemberDirectory;

  /**
   * Property statusMessages
   *
   * @description
   * Adds the status message of identity-service to the member.
   *
   * @type {MemberStatusMessagesService}
   * @readonly
   */
  private readonly statusMessages: MemberStatusMessagesService;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Binds the outbound port and the status messages of the operation.
   *
   * @param {MemberDirectory} directory - The members of organization-service.
   * @param {MemberStatusMessagesService} statusMessages - The status messages of the members.
   * @constructor
   */
  public constructor(directory: MemberDirectory, statusMessages: MemberStatusMessagesService) {
    this.directory = directory;
    this.statusMessages = statusMessages;
  }
  // #endregion

  // #region Methods
  /**
   * Method execute
   *
   * @description
   * Reads the member of the organization of the context, then the status message of its account.
   *
   * @param {string} memberId - Id of the membership.
   * @returns {Promise<Member>} The member.
   * @throws {ProblemException} The failure of organization-service, or that of identity-service
   * (`details.service: identity-service`).
   */
  public async execute(memberId: string): Promise<Member> {
    const member: Member = await this.directory.getMember(memberId);
    const [read]: readonly Member[] = await this.statusMessages.attach([member]);
    return read ?? member;
  }
  // #endregion
}
