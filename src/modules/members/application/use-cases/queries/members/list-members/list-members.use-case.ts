import type { ListMembersInput } from './list-members.input.js';
import type { MemberPage } from '../../../../models/members/member-page.model.js';
import type { MemberDirectory } from '../../../../ports/outbound/organization-service/members/member-directory.port.js';
import type { MemberStatusMessagesService } from '../../../../services/members/member-status-messages.service.js';

/**
 * Class ListMembers
 *
 * @description
 * Lists the members of the current organization through organization-service, which refuses a
 * guest, then adds the status message of each member of the page from identity-service.
 */
export class ListMembers {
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
   * Adds the status messages of identity-service to the members of the page.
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
   * Reads one page of the members of the organization of the context, then the status messages
   * of the accounts of that page only; an empty page reads none.
   *
   * @param {ListMembersInput} input - The page and the filters.
   * @param {'QUERY' | undefined} method - `QUERY` for `QUERY /v1/members`.
   * @returns {Promise<MemberPage>} One page of members, with the totals.
   * @throws {ProblemException} The failure of organization-service, or that of identity-service
   * (`details.service: identity-service`).
   */
  public async execute(input: ListMembersInput, method?: 'QUERY'): Promise<MemberPage> {
    const page: MemberPage =
      method === 'QUERY'
        ? await this.directory.listMembers(input, method)
        : await this.directory.listMembers(input);
    return { ...page, items: await this.statusMessages.attach(page.items) };
  }
  // #endregion
}
