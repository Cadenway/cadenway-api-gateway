import { Module, type FactoryProvider } from '@nestjs/common';

import { ClientsModule } from '../../clients/clients.module.js';
import { IdentityServiceClient } from '../../clients/identity-service.client.js';
import { OrganizationServiceClient } from '../../clients/organization-service.client.js';
import { AuthModule } from '../auth/auth.module.js';
import { RateLimitModule } from '../rate-limit/rate-limit.module.js';
import type { AccountStatusMessages } from './application/ports/outbound/identity-service/status-messages/account-status-messages.port.js';
import type { MemberDirectory } from './application/ports/outbound/organization-service/members/member-directory.port.js';
import { MemberStatusMessagesService } from './application/services/members/member-status-messages.service.js';
import { ChangeMemberRole } from './application/use-cases/commands/members/change-member-role/change-member-role.use-case.js';
import { RemoveMember } from './application/use-cases/commands/members/remove-member/remove-member.use-case.js';
import { GetMember } from './application/use-cases/queries/members/get-member/get-member.use-case.js';
import { ListMembers } from './application/use-cases/queries/members/list-members/list-members.use-case.js';
import { createAccountStatusMessagesAdapter } from './infrastructure/adapters/identity-service/account-status-messages.adapter.js';
import { createMemberDirectoryAdapter } from './infrastructure/adapters/organization-service/member-directory.adapter.js';
import { MembersController } from './presentation/http/controllers/members/members.controller.js';

/**
 * Constant MEMBER_DIRECTORY
 *
 * @description
 * Injection token of the `MemberDirectory` port.
 *
 * @type {unique symbol}
 */
const MEMBER_DIRECTORY: unique symbol = Symbol('MemberDirectory');

/**
 * Constant ACCOUNT_STATUS_MESSAGES
 *
 * @description
 * Injection token of the `AccountStatusMessages` port.
 *
 * @type {unique symbol}
 */
const ACCOUNT_STATUS_MESSAGES: unique symbol = Symbol('AccountStatusMessages');

/**
 * Constant PROVIDERS
 *
 * @description
 * The ports of the capability bound to their adapters, and the use cases bound to the ports.
 *
 * @type {readonly FactoryProvider[]}
 */
const PROVIDERS: readonly FactoryProvider[] = [
  {
    provide: MEMBER_DIRECTORY,
    inject: [OrganizationServiceClient],
    useFactory: createMemberDirectoryAdapter,
  },
  {
    provide: ACCOUNT_STATUS_MESSAGES,
    inject: [IdentityServiceClient],
    useFactory: createAccountStatusMessagesAdapter,
  },
  {
    provide: MemberStatusMessagesService,
    inject: [ACCOUNT_STATUS_MESSAGES],
    useFactory: (statusMessages: AccountStatusMessages): MemberStatusMessagesService =>
      new MemberStatusMessagesService(statusMessages),
  },
  {
    provide: ListMembers,
    inject: [MEMBER_DIRECTORY, MemberStatusMessagesService],
    useFactory: (
      directory: MemberDirectory,
      statusMessages: MemberStatusMessagesService,
    ): ListMembers => new ListMembers(directory, statusMessages),
  },
  {
    provide: GetMember,
    inject: [MEMBER_DIRECTORY, MemberStatusMessagesService],
    useFactory: (
      directory: MemberDirectory,
      statusMessages: MemberStatusMessagesService,
    ): GetMember => new GetMember(directory, statusMessages),
  },
  {
    provide: ChangeMemberRole,
    inject: [MEMBER_DIRECTORY],
    useFactory: (directory: MemberDirectory): ChangeMemberRole => new ChangeMemberRole(directory),
  },
  {
    provide: RemoveMember,
    inject: [MEMBER_DIRECTORY],
    useFactory: (directory: MemberDirectory): RemoveMember => new RemoveMember(directory),
  },
];

/**
 * Class MembersModule
 *
 * @description
 * The member routes of `openapi/public/members.yaml`. The capability owns its ports to
 * organization-service and to the status messages of identity-service, and imports the shared
 * authentication and rate-limit guards.
 */
@Module({
  imports: [AuthModule, RateLimitModule, ClientsModule],
  providers: [...PROVIDERS],
  controllers: [MembersController],
})
export class MembersModule {}
