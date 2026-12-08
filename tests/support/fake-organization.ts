import type {
  AuditEntryPage,
  InvitationLink,
  InvitationLinkPreview,
  OwnershipTransfer,
  ReceivedOwnershipTransferPage,
  Invitation,
  InvitationState,
  Member,
  MyOrganization,
  Organization,
  ReceivedInvitation,
} from '@cadenway/contracts/types/internal/organization-service';
import { vi, type Mock } from 'vitest';

import type { OrganizationServiceClient } from '../../src/clients/organization-service.client.js';
import { ATELIER_NORD_ID, CAMILLE } from './fake-identity.js';

/**
 * Atelier Nord read by its owner, as organization-service returns it (the example of the
 * contract).
 */
export const ATELIER_NORD: Organization = {
  id: ATELIER_NORD_ID,
  name: 'Atelier Nord',
  slug: 'atelier-nord',
  description:
    'Studio de conception de mobilier et d’aménagement, 18 personnes entre Lille et Lyon.',
  website: 'https://ateliernord.fr',
  defaultLanguage: 'fr',
  plan: 'free',
  memberCount: 18,
  role: 'owner',
  createdAt: '2026-03-02T09:00:00Z',
  version: 3,
};

/**
 * Atelier Nord as the picker lists it.
 */
export const MY_ATELIER_NORD: MyOrganization = {
  id: ATELIER_NORD_ID,
  name: 'Atelier Nord',
  slug: 'atelier-nord',
  role: 'owner',
  memberCount: 18,
  plan: 'free',
  joinedAt: '2026-03-02T09:00:00Z',
};

/**
 * Inès Robert, admin of Atelier Nord.
 */
export const INES: Member = {
  id: '019a5f3d-1a2b-7c3d-8e4f-5a6b7c8d9e41',
  userId: '019a5f3c-9e1f-7b2a-8c3d-4e5f6a7b8c31',
  name: 'Inès Robert',
  email: 'ines.robert@ateliernord.fr',
  role: 'admin',
  joinedAt: '2026-03-03T09:40:00Z',
  version: 2,
};

/**
 * Camille Martin, owner of Atelier Nord.
 */
export const CAMILLE_MEMBER: Member = {
  id: '019a5f3d-1a2b-7c3d-8e4f-5a6b7c8d9e40',
  userId: CAMILLE.id,
  name: CAMILLE.name,
  email: CAMILLE.email,
  role: 'owner',
  joinedAt: '2026-03-02T09:00:00Z',
  version: 1,
};

/**
 * A pending invitation of Atelier Nord.
 */
export const MARC_INVITATION: Invitation = {
  id: '019a6b10-3c4d-7e5f-8a6b-7c8d9e0f1a70',
  email: 'marc.roux@ateliernord.fr',
  role: 'member',
  invitedBy: { userId: INES.userId, name: INES.name },
  status: 'pending',
  sentAt: '2026-11-06T16:20:00Z',
  expiresAt: '2026-11-13T16:20:00Z',
  version: 1,
};

/**
 * The invitation of Marc Roux once he accepted it, as `GET /internal/v1/invitations/{id}` returns
 * it.
 */
export const MARC_ACCEPTED_INVITATION: InvitationState = {
  id: MARC_INVITATION.id,
  email: MARC_INVITATION.email,
  role: MARC_INVITATION.role,
  invitedBy: MARC_INVITATION.invitedBy,
  status: 'accepted',
  answeredAt: '2026-11-07T09:30:00Z',
  revokedAt: null,
  sentAt: MARC_INVITATION.sentAt,
  expiresAt: MARC_INVITATION.expiresAt,
  version: 1,
};

/**
 * An invitation addressed to Camille by another organization.
 */
export const LUMEN_INVITATION: ReceivedInvitation = {
  id: '019a6b20-5e6f-7a8b-9c0d-1e2f3a4b5c80',
  organization: {
    id: '019a5f41-7c2e-7a3b-9d4f-6e8a0b2c4d61',
    name: 'Coopérative Lumen',
    slug: 'lumen',
    description: null,
    memberCount: 41,
  },
  role: 'member',
  invitedBy: { userId: INES.userId, name: INES.name },
  expiresAt: '2026-11-15T10:00:00Z',
};

/**
 * One page of the audit log of Atelier Nord, as organization-service returns it (the example of
 * the contract).
 */
export const ATELIER_NORD_AUDIT_PAGE: AuditEntryPage = {
  items: [
    {
      id: '019a6f20-7a1b-7c2d-8e3f-4a5b6c7d8e01',
      occurredAt: '2026-11-07T18:03:00Z',
      category: 'members',
      action: 'member.role-changed',
      actor: { type: 'user', id: CAMILLE.id, name: CAMILLE.name },
      target: { type: 'member', id: INES.id, label: INES.name },
      ipAddress: '192.0.2.14',
      details: { role: 'admin', previousRole: 'member' },
    },
  ],
  nextCursor: 'opaque-cursor-of-the-next-page',
  retentionDays: 90,
};

/**
 * The invitation link of Atelier Nord, with its token (the example of the contract).
 */
export const ATELIER_NORD_LINK: InvitationLink = {
  id: '019a6f40-2c3d-7e4f-8a5b-6c7d8e9f0a31',
  token: 'ExampleOnlyInvitationLinkToken0000',
  role: 'member',
  validityDays: 7,
  allowedEmailDomain: 'ateliernord.fr',
  status: 'active',
  createdBy: { userId: CAMILLE.id, name: CAMILLE.name },
  createdAt: '2026-11-08T09:30:00Z',
  expiresAt: '2026-11-15T09:30:00Z',
};

/**
 * What the join page reads of the link of Atelier Nord.
 */
export const ATELIER_NORD_LINK_PREVIEW: InvitationLinkPreview = {
  organization: {
    id: ATELIER_NORD_ID,
    name: 'Atelier Nord',
    slug: 'atelier-nord',
    description: null,
    memberCount: 18,
  },
  role: 'member',
  allowedEmailDomain: 'ateliernord.fr',
  expiresAt: '2026-11-15T09:30:00Z',
};

/**
 * The pending transfer of ownership of Atelier Nord from Camille to Inès.
 */
export const PENDING_TRANSFER: OwnershipTransfer = {
  id: '019a6f60-4e5f-7a6b-8c7d-9e0f1a2b3c51',
  status: 'pending',
  from: {
    userId: CAMILLE.id,
    memberId: '019a5f3d-1a2b-7c3d-8e4f-5a6b7c8d9e40',
    name: CAMILLE.name,
  },
  to: { userId: INES.userId, memberId: INES.id, name: INES.name },
  requestedAt: '2026-11-08T10:00:00Z',
  expiresAt: '2026-11-15T10:00:00Z',
  answeredAt: null,
};

/**
 * The transfers proposed to the caller: the one of Atelier Nord.
 */
export const RECEIVED_TRANSFERS: ReceivedOwnershipTransferPage = {
  items: [
    {
      id: PENDING_TRANSFER.id,
      organization: { id: ATELIER_NORD_ID, name: 'Atelier Nord', slug: 'atelier-nord' },
      requestedBy: { userId: CAMILLE.id, name: CAMILLE.name },
      expiresAt: PENDING_TRANSFER.expiresAt,
    },
  ],
  nextCursor: null,
};

/**
 * Public methods of the organization-service client.
 */
type OrganizationMethod = {
  [K in keyof OrganizationServiceClient]: OrganizationServiceClient[K] extends (
    ...args: never[]
  ) => unknown
    ? K
    : never;
}[keyof OrganizationServiceClient];

/**
 * The fake of organization-service: one mock per method of its client.
 */
export type FakeOrganization = {
  readonly [K in OrganizationMethod]: Mock<OrganizationServiceClient[K]>;
};

/**
 * Builds a fake whose routes fail until a test gives them an answer.
 *
 * @returns The fake.
 */
export function createFakeOrganization(): FakeOrganization {
  const unexpected = (): Promise<never> => Promise.reject(new Error('Unexpected call.'));
  return {
    createOrganization: vi.fn(unexpected),
    createOrganizationKeyed: vi.fn(unexpected),
    listMyOrganizations: vi.fn(unexpected),
    getOrganization: vi.fn(unexpected),
    reserveOrganizationLogoUpload: vi.fn(unexpected),
    getOrganizationLogoUploadState: vi.fn(unexpected),
    setOrganizationLogo: vi.fn(unexpected),
    deleteOrganizationLogo: vi.fn(unexpected),
    updateOrganization: vi.fn(unexpected),
    listMembers: vi.fn(unexpected),
    queryListMembers: vi.fn(unexpected),
    lookupMemberNames: vi.fn(unexpected),
    checkAutomationRecipient: vi.fn(unexpected),
    getMember: vi.fn(unexpected),
    changeMemberRole: vi.fn(unexpected),
    removeMember: vi.fn(unexpected),
    inviteMembers: vi.fn(unexpected),
    inviteMembersKeyed: vi.fn(unexpected),
    getInvitation: vi.fn(unexpected),
    listInvitations: vi.fn(unexpected),
    revokeInvitation: vi.fn(unexpected),
    resendInvitation: vi.fn(unexpected),
    listReceivedInvitations: vi.fn(unexpected),
    acceptInvitation: vi.fn(unexpected),
    refuseInvitation: vi.fn(unexpected),
    listAuditLog: vi.fn(unexpected),
    openAuditLogExport: vi.fn(unexpected),
    getInvitationLink: vi.fn(unexpected),
    createInvitationLink: vi.fn(unexpected),
    disableInvitationLink: vi.fn(unexpected),
    regenerateInvitationLink: vi.fn(unexpected),
    inspectInvitationLink: vi.fn(unexpected),
    acceptInvitationLink: vi.fn(unexpected),
    getOwnershipTransfer: vi.fn(unexpected),
    requestOwnershipTransfer: vi.fn(unexpected),
    cancelOwnershipTransfer: vi.fn(unexpected),
    listReceivedOwnershipTransfers: vi.fn(unexpected),
    acceptOwnershipTransfer: vi.fn(unexpected),
    declineOwnershipTransfer: vi.fn(unexpected),
    getOrganizationDeletionImpact: vi.fn(unexpected),
    scheduleOrganizationDeletion: vi.fn(unexpected),
    listOwnedOrganizationDeletions: vi.fn(unexpected),
    cancelOrganizationDeletion: vi.fn(unexpected),
  };
}
