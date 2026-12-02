import type {
  Member as PublicMember,
  MemberPage as PublicMemberPage,
} from '@cadenway/contracts/types/public/members';

import type { Member } from '../../../../application/models/members/member.model.js';
import type { MemberPage } from '../../../../application/models/members/member-page.model.js';
import type { StatusMessage } from '../../../../application/models/status-messages/status-message.model.js';

/**
 * Function toMember
 *
 * @description
 * Maps a member to `Member` of `openapi/public/members.yaml`, member by member, so that a member
 * organization-service adds later never reaches the applications before the public contract
 * declares it. `twoStepVerificationEnabled` is passed on as organization-service sends it: present
 * for the owner and the admins, absent for anyone else; `lastActiveAt` likewise, `null` included.
 * `statusMessage` and `statusMessageVersion`
 * are passed on together, rebuilt member by member, when the read found the account at
 * identity-service; both are absent otherwise, and from a role change.
 *
 * @param {Member} member - The member.
 * @returns {PublicMember} The public member.
 */
export function toMember(member: Member): PublicMember {
  return {
    id: member.id,
    userId: member.userId,
    name: member.name,
    email: member.email,
    role: member.role,
    joinedAt: member.joinedAt,
    version: member.version,
    ...(member.twoStepVerificationEnabled === undefined
      ? {}
      : { twoStepVerificationEnabled: member.twoStepVerificationEnabled }),
    ...(member.lastActiveAt === undefined ? {} : { lastActiveAt: member.lastActiveAt }),
    ...toStatusMessageMembers(member),
  };
}

/**
 * Function toStatusMessageMembers
 *
 * @description
 * The `statusMessage` and `statusMessageVersion` of a public member: both when the member carries
 * both, none otherwise, as the contract requires them present together.
 *
 * @param {Member} member - The member.
 * @returns {Pick<PublicMember, 'statusMessage' | 'statusMessageVersion'>} The two members, or none.
 */
function toStatusMessageMembers(
  member: Member,
): Pick<PublicMember, 'statusMessage' | 'statusMessageVersion'> {
  const message: StatusMessage | null | undefined = member.statusMessage;
  if (message === undefined || member.statusMessageVersion === undefined) {
    return {};
  }
  return {
    statusMessage:
      message === null
        ? null
        : {
            icon: message.icon,
            text: message.text,
            clearAfter: message.clearAfter,
            clearsAt: message.clearsAt,
          },
    statusMessageVersion: member.statusMessageVersion,
  };
}

/**
 * Function toMemberPage
 *
 * @description
 * Maps a page of members to `MemberPage`, member by member.
 *
 * @param {MemberPage} page - The page.
 * @returns {PublicMemberPage} The public page.
 */
export function toMemberPage(page: MemberPage): PublicMemberPage {
  return {
    items: page.items.map(toMember),
    nextCursor: page.nextCursor,
    total: page.total,
    counts: {
      owner: page.counts.owner,
      admin: page.counts.admin,
      member: page.counts.member,
      guest: page.counts.guest,
    },
  };
}
