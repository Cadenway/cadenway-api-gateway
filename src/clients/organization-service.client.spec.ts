import {
  InternalHttpClient,
  InternalTokenSigner,
  InternalTokenVerifier,
  ProblemException,
  runWithOrganizationContext,
  type Ed25519PrivateJwk,
  type InternalPrincipal,
  type OrganizationContext,
} from '@cadenway/nest-common';
import { beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import { ATELIER_NORD_ID, CAMILLE } from '../../tests/support/fake-identity.js';
import {
  ATELIER_NORD,
  ATELIER_NORD_AUDIT_PAGE,
  ATELIER_NORD_LINK,
  ATELIER_NORD_LINK_PREVIEW,
  PENDING_TRANSFER,
  RECEIVED_TRANSFERS,
  INES,
  LUMEN_INVITATION,
  MARC_INVITATION,
  MY_ATELIER_NORD,
} from '../../tests/support/fake-organization.js';
import {
  GATEWAY_ISSUER,
  generateSigningKeys,
  type SigningKeys,
} from '../../tests/support/test-environment.js';
import { runWithClientAddress } from '../infrastructure/http/client-address-context.js';
import { observingFetch } from '../infrastructure/http/response-observation.js';
import {
  KeyedAnswerProblemException,
  RetryableProblemException,
} from '../problems/upstream-answer.js';
import { ORGANIZATION_SERVICE, OrganizationServiceClient } from './organization-service.client.js';

/**
 * A call the fake organization-service received.
 */
interface RecordedCall {
  // #region Properties
  /** HTTP method. */
  readonly method: string;

  /** Absolute URL called. */
  readonly url: string;

  /** Parsed JSON body, `undefined` without one. */
  readonly body: unknown;

  /** `If-Match` of the call. */
  readonly ifMatch: string | null;

  /** Idempotency key supplied for a reservation. */
  readonly idempotencyKey: string | null;

  /** `X-Forwarded-For` of the call. */
  readonly forwardedFor: string | null;

  /** The internal token, verified as organization-service verifies it. */
  readonly principal: InternalPrincipal;
  // #endregion
}

/**
 * Constant BASE_URL
 *
 * @description
 * `ORGANIZATION_SERVICE_URL` of the tests.
 *
 * @type {string}
 */
const BASE_URL: string = 'http://organization-service.test:3011';

/**
 * Constant OWNER
 *
 * @description
 * Organization context of Camille, owner of Atelier Nord.
 *
 * @type {OrganizationContext}
 */
const OWNER: OrganizationContext = {
  organizationId: ATELIER_NORD_ID,
  actor: { type: 'user', id: CAMILLE.id },
  role: 'owner',
  scopes: ['members:read'],
};

/**
 * Function json
 *
 * @description
 * A JSON response of the fake organization-service.
 *
 * @param {number} status - HTTP status.
 * @param {unknown} body - JSON body.
 * @returns {Response} The response.
 */
function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });
}

describe('OrganizationServiceClient', () => {
  let signer: InternalTokenSigner;
  let verifier: InternalTokenVerifier;
  let calls: RecordedCall[];
  let answer: Mock<() => Response>;
  let client: OrganizationServiceClient;

  it('uses the current actor and selected organization for the private automation recipient proof', async () => {
    answer.mockReturnValue(
      Response.json(
        { eligible: true },
        {
          headers: { 'Cache-Control': 'private, no-store' },
        },
      ),
    );
    const userId = '019a700b-1a2b-7c3d-8e4f-5a6b7c8d9e03';
    await expect(
      runWithOrganizationContext(OWNER, () => client.checkAutomationRecipient(userId)),
    ).resolves.toBe(true);
    expect(calls).toMatchObject([
      {
        method: 'POST',
        url: `${BASE_URL}/internal/v1/automation-recipients/check`,
        body: { userId },
        principal: {
          actor: OWNER.actor,
          organizationId: OWNER.organizationId,
          audience: ORGANIZATION_SERVICE,
        },
      },
    ]);
  });

  it('refuses an automation recipient decision without its private cache policy', async () => {
    answer.mockReturnValue(Response.json({ eligible: true }));
    await expect(
      runWithOrganizationContext(OWNER, () =>
        client.checkAutomationRecipient('019a700b-1a2b-7c3d-8e4f-5a6b7c8d9e03'),
      ),
    ).rejects.toMatchObject({
      problem: { status: 503, code: 'upstream.failed', details: { service: ORGANIZATION_SERVICE } },
    });
  });

  beforeAll(async () => {
    const keys: SigningKeys = generateSigningKeys();
    signer = await InternalTokenSigner.create({
      issuer: GATEWAY_ISSUER,
      privateJwk: JSON.parse(keys.privateJwk) as Ed25519PrivateJwk,
    });
    verifier = await InternalTokenVerifier.create({
      audience: ORGANIZATION_SERVICE,
      trustedIssuers: { [GATEWAY_ISSUER]: [keys.publicJwk] },
    });
  });

  beforeEach(() => {
    calls = [];
    answer = vi.fn(() => new Response(null, { status: 204 }));
    const fetchImplementation: typeof fetch = async (
      input: string | URL | Request,
      init?: RequestInit,
    ): Promise<Response> => {
      const headers: Headers = new Headers(init?.headers);
      calls.push({
        method: init?.method ?? 'GET',
        url: input instanceof Request ? input.url : input.toString(),
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
        ifMatch: headers.get('If-Match'),
        idempotencyKey: headers.get('Idempotency-Key'),
        forwardedFor: headers.get('X-Forwarded-For'),
        principal: await verifier.verify(
          (headers.get('Authorization') ?? '').replace(/^Bearer /u, ''),
        ),
      });
      return answer();
    };
    client = new OrganizationServiceClient(
      new InternalHttpClient({
        service: ORGANIZATION_SERVICE,
        baseUrl: BASE_URL,
        signer,
        // As `ClientsModule` builds it: the keyed creation reads the headers of its answers.
        fetch: observingFetch(fetchImplementation),
      }),
    );
  });

  /**
   * Runs a call in the organization context of Camille.
   *
   * @param call - The call.
   * @returns What it resolved with.
   */
  function asOwner<TResult>(call: () => Promise<TResult>): Promise<TResult> {
    return runWithOrganizationContext(OWNER, call);
  }

  it('reads the organization of the context, with an internal token for organization-service carrying it', async () => {
    answer.mockReturnValue(json(200, { ...ATELIER_NORD, internalNote: 'dropped' }));

    await expect(asOwner(() => client.getOrganization())).resolves.toEqual(ATELIER_NORD);
    expect(calls[0]).toMatchObject({
      method: 'GET',
      url: `${BASE_URL}/internal/v1/organization`,
      principal: {
        issuer: GATEWAY_ISSUER,
        audience: ORGANIZATION_SERVICE,
        actor: { type: 'user', id: CAMILLE.id },
        organizationId: ATELIER_NORD_ID,
        role: 'owner',
        scopes: ['members:read'],
      },
    });
  });

  it('validates the name lookup and signs the caller organization', async () => {
    answer.mockReturnValue(json(200, { items: [{ userId: CAMILLE.id, name: 'Camille' }] }));

    await expect(asOwner(() => client.lookupMemberNames([CAMILLE.id]))).resolves.toEqual({
      items: [{ userId: CAMILLE.id, name: 'Camille' }],
    });
    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: `${BASE_URL}/internal/v1/member-names/lookup`,
      body: { userIds: [CAMILLE.id] },
      principal: { actor: { type: 'user', id: CAMILLE.id }, organizationId: ATELIER_NORD_ID },
    });
    await expect(asOwner(() => client.lookupMemberNames([]))).rejects.toThrow(
      'outside the internal contract',
    );
    expect(calls).toHaveLength(1);
  });

  it('creates an organization, without retrying a 503', async () => {
    answer.mockReturnValue(json(503, { type: 'about:blank', title: 'x', status: 503, code: 'x' }));

    await expect(
      asOwner(() =>
        client.createOrganization({
          name: 'Atelier Nord',
          teamSize: '6-20',
          primaryUse: 'other',
          inviteEmails: [],
        }),
      ),
    ).rejects.toMatchObject({ problem: { status: 503, code: 'upstream.unavailable' } });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      method: 'POST',
      url: `${BASE_URL}/internal/v1/organizations`,
    });
  });

  it('answers the creation, checked against the contract', async () => {
    answer.mockReturnValue(json(201, { organization: ATELIER_NORD, invitations: [] }));

    await expect(
      asOwner(() =>
        client.createOrganization({
          name: 'Atelier Nord',
          teamSize: '6-20',
          primaryUse: 'other',
          inviteEmails: [],
        }),
      ),
    ).resolves.toEqual({ organization: ATELIER_NORD, invitations: [] });
  });

  it('lists the organizations of the user with the page in the query, retried once after a 503', async () => {
    answer
      .mockReturnValueOnce(new Response(null, { status: 503 }))
      .mockReturnValue(json(200, { items: [MY_ATELIER_NORD], nextCursor: null }));

    await expect(
      asOwner(() => client.listMyOrganizations({ cursor: 'next', limit: 10 })),
    ).resolves.toEqual({ items: [MY_ATELIER_NORD], nextCursor: null });
    expect(calls).toHaveLength(2);
    expect(calls[1]?.url).toBe(`${BASE_URL}/internal/v1/organizations?cursor=next&limit=10`);
  });

  it('relays If-Match on the change of the organization', async () => {
    answer.mockReturnValue(json(200, ATELIER_NORD));

    await asOwner(() => client.updateOrganization({ description: null }, '"3"'));

    expect(calls[0]).toMatchObject({
      method: 'PATCH',
      url: `${BASE_URL}/internal/v1/organization`,
      body: { description: null },
      ifMatch: '"3"',
    });
  });

  describe('logo ownership', () => {
    const uploadId = '019a7003-4d5e-7f6a-8b9c-0d1e2f3a4b01';
    const reservation = { uploadId, expiresAt: '2026-11-20T20:00:00.000Z' };
    const logoPath = '/internal/v1/organization/logo';

    it('preserves the logo reference on the authorized organization read', async () => {
      answer.mockReturnValueOnce(json(200, { ...ATELIER_NORD, logoId: uploadId }));
      await expect(asOwner(() => client.getOrganization())).resolves.toMatchObject({
        logoId: uploadId,
      });
    });

    it('relays the logo declaration, verified organization and replay key', async () => {
      const upload = { contentType: 'image/svg+xml', sizeBytes: 43_024 } as const;
      const response = json(201, reservation);
      response.headers.set('Location', `${logoPath}/uploads/${uploadId}`);
      answer.mockReturnValueOnce(response);

      await expect(
        asOwner(() => client.reserveOrganizationLogoUpload(upload, 'logo-replay')),
      ).resolves.toStrictEqual(reservation);
      expect(calls[0]).toMatchObject({
        method: 'POST',
        url: `${BASE_URL}${logoPath}/uploads`,
        body: upload,
        idempotencyKey: 'logo-replay',
        principal: { actor: OWNER.actor, organizationId: ATELIER_NORD_ID, role: 'owner' },
      });
    });

    it('sends one reservation even when it carries a replay key and Organization returns 503', async () => {
      answer.mockReturnValueOnce(new Response(null, { status: 503 }));

      await expect(
        asOwner(() =>
          client.reserveOrganizationLogoUpload(
            { contentType: 'image/png', sizeBytes: 500 },
            'logo-replay',
          ),
        ),
      ).rejects.toMatchObject({ problem: { status: 503, code: 'upstream.unavailable' } });
      expect(calls).toHaveLength(1);
    });

    it('relays the unsupported declaration so Organization returns its typed refusal', async () => {
      const declaration = { contentType: 'image/tiff', sizeBytes: 500 };
      answer.mockReturnValueOnce(
        json(422, {
          title: 'Unsupported logo source',
          status: 422,
          code: 'media.unsupported-type',
        }),
      );

      await expect(
        asOwner(() => client.reserveOrganizationLogoUpload(declaration, undefined)),
      ).rejects.toMatchObject({ problem: { status: 422, code: 'media.unsupported-type' } });
      expect(calls[0]?.body).toStrictEqual(declaration);
    });

    it('validates the state of the requested logo reservation', async () => {
      answer
        .mockReturnValueOnce(json(200, { ...reservation, state: 'committed' }))
        .mockReturnValueOnce(json(200, { ...reservation, state: 'pending' }));

      await expect(
        asOwner(() => client.getOrganizationLogoUploadState(uploadId)),
      ).resolves.toStrictEqual({
        ...reservation,
        state: 'committed',
      });
      await expect(
        asOwner(() =>
          client.getOrganizationLogoUploadState('019a7003-4d5e-7f6a-8b9c-0d1e2f3a4b02'),
        ),
      ).rejects.toMatchObject({ problem: { status: 503, code: 'upstream.failed' } });
      expect(calls[0]?.url).toBe(`${BASE_URL}${logoPath}/uploads/${uploadId}`);
    });

    it('relays a strong commit ETag and rejects a deletion without an ETag', async () => {
      answer
        .mockReturnValueOnce(new Response(null, { status: 204, headers: { ETag: '"12"' } }))
        .mockReturnValueOnce(new Response(null, { status: 204 }));

      await expect(
        asOwner(() => client.setOrganizationLogo(uploadId, '"11"')),
      ).resolves.toStrictEqual({
        etag: '"12"',
      });
      await expect(asOwner(() => client.deleteOrganizationLogo(undefined))).rejects.toMatchObject({
        problem: { status: 503, code: 'upstream.failed' },
      });
      expect(calls).toMatchObject([
        { method: 'PUT', url: `${BASE_URL}${logoPath}`, body: { uploadId }, ifMatch: '"11"' },
        { method: 'DELETE', url: `${BASE_URL}${logoPath}`, body: undefined, ifMatch: null },
      ]);
    });
  });

  it('lists the members with the roles comma-separated', async () => {
    answer.mockReturnValue(
      json(200, {
        items: [INES],
        nextCursor: null,
        total: 1,
        counts: { owner: 1, admin: 1, member: 0, guest: 0 },
      }),
    );

    await asOwner(() =>
      client.listMembers({ limit: 20, search: 'inès', role: ['owner', 'admin'] }),
    );

    expect(calls[0]?.url).toBe(
      `${BASE_URL}/internal/v1/members?limit=20&search=in%C3%A8s&role=owner%2Cadmin`,
    );
  });

  it('sends member filters as a JSON QUERY in the verified organization', async () => {
    answer.mockReturnValue(
      json(200, {
        items: [INES],
        nextCursor: null,
        total: 1,
        counts: { owner: 1, admin: 1, member: 0, guest: 0 },
      }),
    );
    const body = { limit: 20, search: 'inès', role: ['owner', 'admin'] as ('owner' | 'admin')[] };
    await asOwner(() => client.queryListMembers(body));
    expect(calls[0]).toMatchObject({
      method: 'QUERY',
      url: `${BASE_URL}/internal/v1/members`,
      body,
      principal: { actor: OWNER.actor, organizationId: OWNER.organizationId },
    });
  });

  it('reads, changes and removes a member', async () => {
    answer
      .mockReturnValueOnce(json(200, INES))
      .mockReturnValueOnce(json(200, { ...INES, role: 'member' }))
      .mockReturnValueOnce(new Response(null, { status: 204 }));

    await asOwner(() => client.getMember(INES.id));
    await asOwner(() => client.changeMemberRole(INES.id, { role: 'member' }, undefined));
    await asOwner(() => client.removeMember(INES.id));

    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      `GET ${BASE_URL}/internal/v1/members/${INES.id}`,
      `PATCH ${BASE_URL}/internal/v1/members/${INES.id}`,
      `DELETE ${BASE_URL}/internal/v1/members/${INES.id}`,
    ]);
    expect(calls[1]).toMatchObject({ body: { role: 'member' }, ifMatch: null });
  });

  it('invites, lists, revokes and resends invitations of the organization', async () => {
    answer
      .mockReturnValueOnce(json(200, { invitations: [] }))
      .mockReturnValueOnce(json(200, { items: [MARC_INVITATION], nextCursor: null, total: 1 }))
      .mockReturnValueOnce(new Response(null, { status: 204 }))
      .mockReturnValueOnce(json(200, MARC_INVITATION));

    await asOwner(() => client.inviteMembers({ emails: [MARC_INVITATION.email], role: 'member' }));
    await asOwner(() => client.listInvitations({ limit: 50 }));
    await asOwner(() => client.revokeInvitation(MARC_INVITATION.id));
    await asOwner(() => client.resendInvitation(MARC_INVITATION.id));

    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      `POST ${BASE_URL}/internal/v1/invitations`,
      `GET ${BASE_URL}/internal/v1/invitations?limit=50`,
      `DELETE ${BASE_URL}/internal/v1/invitations/${MARC_INVITATION.id}`,
      `POST ${BASE_URL}/internal/v1/invitations/${MARC_INVITATION.id}/resend`,
    ]);
    expect(calls[3]?.body).toEqual({});
  });

  it('sends a keyed batch to the invitation batches with its Idempotency-Key unchanged', async () => {
    const result = {
      invitations: [
        { email: MARC_INVITATION.email, outcome: 'invited', invitationId: MARC_INVITATION.id },
      ],
    };
    answer.mockReturnValue(json(200, result));

    await expect(
      asOwner(() =>
        client.inviteMembersKeyed({ emails: [MARC_INVITATION.email], role: 'member' }, 'batch-7'),
      ),
    ).resolves.toEqual(result);

    expect(calls).toMatchObject([
      {
        method: 'POST',
        url: `${BASE_URL}/internal/v1/invitation-batches`,
        body: { emails: [MARC_INVITATION.email], role: 'member' },
        idempotencyKey: 'batch-7',
        principal: { actor: OWNER.actor, organizationId: OWNER.organizationId },
      },
    ]);
  });

  it('never sends an Idempotency-Key with a batch to the plain invitation', async () => {
    answer.mockReturnValue(json(200, { invitations: [] }));

    await asOwner(() => client.inviteMembers({ emails: [MARC_INVITATION.email], role: 'member' }));

    expect(calls).toMatchObject([
      { url: `${BASE_URL}/internal/v1/invitations`, idempotencyKey: null },
    ]);
  });

  it.each([
    [
      'a problem of another code',
      json(404, {
        type: 'about:blank',
        title: 'Not Found',
        status: 404,
        code: 'request.not-found',
      }),
    ],
    ['a body that is not a problem', new Response('Cannot POST', { status: 404 })],
  ])(
    'answers a 404 with %s on a keyed batch as 503 upstream.unavailable with a retry delay, without calling the plain invitation',
    async (_name, notFound) => {
      answer.mockReturnValue(notFound);

      const failure: unknown = await asOwner(() =>
        client.inviteMembersKeyed({ emails: [MARC_INVITATION.email], role: 'member' }, 'batch-7'),
      ).catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(RetryableProblemException);
      expect((failure as RetryableProblemException).retryAfterSeconds).toBe(10);
      expect((failure as RetryableProblemException).problem).toMatchObject({
        status: 503,
        code: 'upstream.unavailable',
        details: { service: ORGANIZATION_SERVICE },
      });
      expect(calls.map((call) => call.url)).toEqual([`${BASE_URL}/internal/v1/invitation-batches`]);
    },
  );

  it('relays 404 organization.not-found of a keyed batch as it is', async () => {
    answer.mockReturnValue(
      json(404, {
        type: 'about:blank',
        title: 'Not Found',
        status: 404,
        code: 'organization.not-found',
      }),
    );

    const failure: unknown = await asOwner(() =>
      client.inviteMembersKeyed({ emails: [MARC_INVITATION.email], role: 'member' }, 'batch-7'),
    ).catch((error: unknown) => error);

    expect(failure).not.toBeInstanceOf(RetryableProblemException);
    expect((failure as ProblemException).problem).toMatchObject({
      status: 404,
      code: 'organization.not-found',
    });
  });

  it.each([
    [409, 'idempotency.request-in-progress'],
    [422, 'idempotency.key-reused'],
  ])('relays %i %s of a keyed batch with its code', async (status, code) => {
    answer.mockReturnValue(json(status, { type: 'about:blank', title: 'x', status, code }));

    await expect(
      asOwner(() =>
        client.inviteMembersKeyed({ emails: [MARC_INVITATION.email], role: 'member' }, 'batch-7'),
      ),
    ).rejects.toMatchObject({ problem: { status, code } });
  });

  it.each([
    [
      'keyed batch',
      (): Promise<unknown> =>
        client.inviteMembersKeyed({ emails: [MARC_INVITATION.email], role: 'member' }, 'batch-7'),
    ],
    [
      'plain invitation',
      (): Promise<unknown> =>
        client.inviteMembers({ emails: [MARC_INVITATION.email], role: 'member' }),
    ],
  ])(
    'relays 429 invitation.keyed-batch-limit-reached of a %s with its details, never retried nor counted by the circuit breaker',
    async (_name, invite) => {
      const nextAvailableAt = '2026-11-08T09:15:00Z';
      answer.mockImplementation(() =>
        json(429, {
          type: 'about:blank',
          title: 'Too Many Requests',
          status: 429,
          code: 'invitation.keyed-batch-limit-reached',
          details: { nextAvailableAt },
        }),
      );

      for (let attempt = 1; attempt <= 6; attempt += 1) {
        const failure: unknown = await asOwner(invite).catch((error: unknown) => error);

        expect(failure).not.toBeInstanceOf(RetryableProblemException);
        expect((failure as ProblemException).problem).toMatchObject({
          status: 429,
          code: 'invitation.keyed-batch-limit-reached',
          details: { nextAvailableAt, service: ORGANIZATION_SERVICE },
        });
      }
      // One call per request: a 429 is never retried. Six in a row, past the five consecutive
      // failures that open the breaker, and the next call still reaches organization-service.
      expect(calls).toHaveLength(6);
      answer.mockImplementation(() => json(200, { invitations: [] }));

      await asOwner(invite);

      expect(calls).toHaveLength(7);
    },
  );

  it('retries a keyed batch once after a 503, as its key makes the repeat replay', async () => {
    answer
      .mockReturnValueOnce(new Response(null, { status: 503 }))
      .mockReturnValue(json(200, { invitations: [] }));

    await asOwner(() =>
      client.inviteMembersKeyed({ emails: [MARC_INVITATION.email], role: 'member' }, 'batch-7'),
    );

    expect(calls.map((call) => call.idempotencyKey)).toEqual(['batch-7', 'batch-7']);
  });

  it('reads an invitation of the organization in any state', async () => {
    const accepted = {
      ...MARC_INVITATION,
      status: 'accepted',
      answeredAt: '2026-11-07T09:30:00Z',
      revokedAt: null,
    };
    answer.mockReturnValue(json(200, accepted));

    await expect(asOwner(() => client.getInvitation(MARC_INVITATION.id))).resolves.toEqual(
      accepted,
    );
    expect(calls[0]).toMatchObject({
      method: 'GET',
      url: `${BASE_URL}/internal/v1/invitations/${MARC_INVITATION.id}`,
    });
  });

  it('answers an invitation without its lifecycle dates as 503 upstream.failed', async () => {
    answer.mockReturnValue(json(200, MARC_INVITATION));

    await expect(asOwner(() => client.getInvitation(MARC_INVITATION.id))).rejects.toMatchObject({
      problem: { status: 503, code: 'upstream.failed' },
    });
  });

  it('lists, accepts and refuses the invitations of the user', async () => {
    answer
      .mockReturnValueOnce(json(200, { items: [LUMEN_INVITATION], nextCursor: null }))
      .mockReturnValueOnce(json(200, MY_ATELIER_NORD))
      .mockReturnValueOnce(new Response(null, { status: 204 }));

    await asOwner(() => client.listReceivedInvitations(CAMILLE.id, { limit: 50 }));
    await asOwner(() => client.acceptInvitation(CAMILLE.id, LUMEN_INVITATION.id));
    await asOwner(() => client.refuseInvitation(CAMILLE.id, LUMEN_INVITATION.id));

    const prefix = `${BASE_URL}/internal/v1/users/${CAMILLE.id}/invitations`;
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      `GET ${prefix}?limit=50`,
      `POST ${prefix}/${LUMEN_INVITATION.id}/accept`,
      `POST ${prefix}/${LUMEN_INVITATION.id}/refuse`,
    ]);
    expect(calls[1]?.body).toEqual({});
  });

  it('relays a client error with its code and details, naming organization-service', async () => {
    answer.mockReturnValue(
      json(409, {
        type: 'about:blank',
        title: 'Conflict',
        status: 409,
        code: 'organization.slug-taken',
        details: { slug: 'atelier-nord' },
      }),
    );

    const failure: unknown = await asOwner(() =>
      client.updateOrganization({ slug: 'x' }, undefined),
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ProblemException);
    expect((failure as ProblemException).problem).toMatchObject({
      status: 409,
      code: 'organization.slug-taken',
      details: { slug: 'atelier-nord', service: ORGANIZATION_SERVICE },
    });
  });

  it('answers an answer outside the contract as 503 upstream.failed, naming members only', async () => {
    answer.mockReturnValue(json(200, { ...INES, email: 'not-an-address' }));

    const failure: unknown = await asOwner(() => client.getMember(INES.id)).catch(
      (error: unknown) => error,
    );

    expect((failure as ProblemException).problem).toMatchObject({
      status: 503,
      code: 'upstream.failed',
      details: { service: ORGANIZATION_SERVICE },
    });
    expect(JSON.stringify((failure as ProblemException).problem)).not.toContain('not-an-address');
  });

  it('answers a success status the operation does not declare as 503 upstream.failed', async () => {
    answer.mockReturnValue(json(200, {}));

    await expect(asOwner(() => client.removeMember(INES.id))).rejects.toMatchObject({
      problem: { status: 503, code: 'upstream.failed' },
    });
  });

  it('never retries the removal of a member, whose repeat would answer 404', async () => {
    answer.mockReturnValue(new Response(null, { status: 503 }));

    await expect(asOwner(() => client.removeMember(INES.id))).rejects.toMatchObject({
      problem: { status: 503, code: 'upstream.unavailable' },
    });
    expect(calls).toHaveLength(1);
  });

  it('retries the revocation of an invitation once after a 503, as its repeat answers 204', async () => {
    answer
      .mockReturnValueOnce(new Response(null, { status: 503 }))
      .mockReturnValue(new Response(null, { status: 204 }));

    await asOwner(() => client.revokeInvitation(MARC_INVITATION.id));

    expect(calls).toHaveLength(2);
  });

  describe('keyed organization creation', () => {
    const key = '019afb2c-4d1e-7a3b-8c5d-6e7f8a9b0c1d';
    const creation: Parameters<OrganizationServiceClient['createOrganization']>[0] = {
      name: 'Atelier Nord',
      teamSize: '6-20',
      primaryUse: 'other',
      inviteEmails: [],
    };
    const created = { organization: ATELIER_NORD, invitations: [] };

    /**
     * An answer of the keyed route, with its headers.
     *
     * @param status - HTTP status.
     * @param body - JSON body.
     * @param headers - Further headers.
     * @returns The response.
     */
    function keyedAnswer(
      status: number,
      body: unknown,
      headers: Readonly<Record<string, string>> = {},
    ): Response {
      const response: Response = json(status, body);
      for (const [name, value] of Object.entries(headers)) {
        response.headers.set(name, value);
      }
      return response;
    }

    /**
     * A problem document of the keyed route.
     *
     * @param status - HTTP status.
     * @param code - Code of the problem.
     * @param details - Details of the problem.
     * @returns The document.
     */
    function problem(status: number, code: string, details?: object): object {
      return {
        type: 'about:blank',
        title: 'x',
        status,
        code,
        ...(details === undefined ? {} : { details }),
      };
    }

    /**
     * Runs a keyed creation as Camille and returns what it rejected with.
     *
     * @returns The failure.
     */
    function failedCreation(): Promise<unknown> {
      return asOwner(() => client.createOrganizationKeyed({ ...creation }, key)).then(
        () => {
          throw new Error('The keyed creation resolved.');
        },
        (error: unknown) => error,
      );
    }

    it.each(['recorded', 'replayed'])(
      'creates through the keyed route with the key and resolves with %s',
      async (keyStatus) => {
        answer.mockReturnValue(
          keyedAnswer(201, created, { 'Idempotency-Key-Status': keyStatus, ETag: '"1"' }),
        );

        await expect(
          asOwner(() => client.createOrganizationKeyed({ ...creation }, key)),
        ).resolves.toEqual({ created, idempotencyKeyStatus: keyStatus });
        expect(calls).toMatchObject([
          {
            method: 'POST',
            url: `${BASE_URL}/internal/v1/organization-creations`,
            body: creation,
            idempotencyKey: key,
            principal: { actor: OWNER.actor, audience: ORGANIZATION_SERVICE },
          },
        ]);
      },
    );

    it('never sends an Idempotency-Key with the plain creation', async () => {
      answer.mockReturnValue(json(201, created));

      await asOwner(() => client.createOrganization({ ...creation }));

      expect(calls).toMatchObject([
        { url: `${BASE_URL}/internal/v1/organizations`, idempotencyKey: null },
      ]);
    });

    it.each([
      [404, 'user.not-synchronized', 'refused', undefined, undefined],
      [404, 'user.not-synchronized', 'replayed', undefined, undefined],
      [409, 'organization.slug-taken', 'replayed', { slug: 'atelier-nord' }, undefined],
      [409, 'idempotency.request-in-progress', 'refused', undefined, undefined],
      [422, 'idempotency.key-reused', 'refused', undefined, undefined],
      [422, 'idempotency.key-expired', 'refused', undefined, undefined],
      [422, 'organization.slug-reserved', 'refused', { slug: 'home' }, undefined],
      [
        429,
        'invitation.daily-limit-reached',
        'replayed',
        { remaining: 0, nextAvailableAt: '2026-11-08T08:40:00Z' },
        '7',
      ],
      [
        429,
        'organization.keyed-creation-limit-reached',
        'refused',
        { nextAvailableAt: '2026-11-08T08:40:00Z' },
        '120',
      ],
    ] as const)(
      'keeps the headers of %i %s %s, never retried',
      async (status, code, keyStatus, details, retryAfter) => {
        answer.mockReturnValue(
          keyedAnswer(status, problem(status, code, details), {
            'Idempotency-Key-Status': keyStatus,
            ...(retryAfter === undefined ? {} : { 'Retry-After': retryAfter }),
          }),
        );

        const failure: unknown = await failedCreation();

        expect(failure).toBeInstanceOf(KeyedAnswerProblemException);
        expect(failure).toMatchObject({
          idempotencyKeyStatus: keyStatus,
          retryAfter,
          problem: { status, code, details: { ...details, service: ORGANIZATION_SERVICE } },
        });
        expect(calls).toHaveLength(1);
      },
    );

    it('keeps only a Retry-After in whole seconds', async () => {
      answer.mockReturnValue(
        keyedAnswer(429, problem(429, 'organization.keyed-creation-limit-reached'), {
          'Idempotency-Key-Status': 'refused',
          'Retry-After': 'Sun, 08 Nov 2026 08:40:00 GMT',
        }),
      );

      await expect(failedCreation()).resolves.toMatchObject({
        idempotencyKeyStatus: 'refused',
        retryAfter: undefined,
      });
    });

    it.each([
      ['400 of its validation', keyedAnswer(400, problem(400, 'request.invalid'))],
      ['401 of its token guard', keyedAnswer(401, problem(401, 'auth.token-invalid'))],
      ['403 of its token guard', keyedAnswer(403, problem(403, 'auth.issuer-not-allowed'))],
      ['404 of a release without the route', keyedAnswer(404, problem(404, 'http.not-found'))],
      ['404 without a problem body', new Response('Cannot POST', { status: 404 })],
      [
        '404 user.not-synchronized without the header',
        keyedAnswer(404, problem(404, 'user.not-synchronized')),
      ],
      ['409 without the header', keyedAnswer(409, problem(409, 'organization.slug-taken'))],
      ['500', keyedAnswer(500, problem(500, 'internal.unexpected'))],
      [
        '503, even with the header',
        keyedAnswer(503, problem(503, 'x'), { 'Idempotency-Key-Status': 'refused' }),
      ],
      ['201 without the header', keyedAnswer(201, created)],
      [
        '201 outside its contract',
        keyedAnswer(201, { organization: {} }, { 'Idempotency-Key-Status': 'recorded' }),
      ],
      ['201 with an empty header', keyedAnswer(201, created, { 'Idempotency-Key-Status': '' })],
    ])(
      'answers %s as 503 upstream.unavailable with a retry delay, called once',
      async (_name, upstream) => {
        answer.mockReturnValue(upstream);

        const failure: unknown = await failedCreation();

        expect(failure).toBeInstanceOf(RetryableProblemException);
        expect(failure).not.toBeInstanceOf(KeyedAnswerProblemException);
        expect((failure as RetryableProblemException).retryAfterSeconds).toBe(10);
        expect((failure as RetryableProblemException).problem).toMatchObject({
          status: 503,
          code: 'upstream.unavailable',
          details: { service: ORGANIZATION_SERVICE },
        });
        expect(calls).toHaveLength(1);
      },
    );

    it('answers a lost connection as 503 upstream.unavailable with a retry delay, never retried', async () => {
      answer.mockImplementation(() => {
        throw new TypeError('fetch failed');
      });

      const failure: unknown = await failedCreation();

      expect(failure).toBeInstanceOf(RetryableProblemException);
      expect((failure as RetryableProblemException).problem).toMatchObject({
        status: 503,
        code: 'upstream.unavailable',
      });
      expect(calls).toHaveLength(1);
    });
  });

  describe('client address', () => {
    it('sends the trusted client address in X-Forwarded-For on every relayed call', async () => {
      answer.mockReturnValue(new Response(null, { status: 204 }));

      await runWithClientAddress('203.0.113.9', () =>
        asOwner(() => client.revokeInvitation(MARC_INVITATION.id)),
      );

      expect(calls[0]?.forwardedFor).toBe('203.0.113.9');
    });

    it('sends no X-Forwarded-For outside a request or for a value that is not one address', async () => {
      answer.mockReturnValue(new Response(null, { status: 204 }));

      await asOwner(() => client.revokeInvitation(MARC_INVITATION.id));
      await runWithClientAddress('198.51.100.1, 203.0.113.9', () =>
        asOwner(() => client.revokeInvitation(MARC_INVITATION.id)),
      );

      expect(calls.map((call) => call.forwardedFor)).toEqual([null, null]);
    });
  });

  describe('audit log', () => {
    it('relays the filters and the cursor and checks the private cache policy', async () => {
      answer.mockReturnValue(
        Response.json(ATELIER_NORD_AUDIT_PAGE, {
          headers: { 'Cache-Control': 'private, no-store' },
        }),
      );

      await expect(
        asOwner(() =>
          client.listAuditLog({
            cursor: 'opaque',
            limit: 20,
            category: ['members', 'invitations'],
            actorId: CAMILLE.id,
          }),
        ),
      ).resolves.toEqual(ATELIER_NORD_AUDIT_PAGE);
      const url = new URL(calls[0]?.url ?? '');
      expect(url.pathname).toBe('/internal/v1/audit-log');
      expect(Object.fromEntries(url.searchParams)).toEqual({
        cursor: 'opaque',
        limit: '20',
        category: 'members,invitations',
        actorId: CAMILLE.id,
      });
    });

    it('refuses a page without its private cache policy', async () => {
      answer.mockReturnValue(Response.json(ATELIER_NORD_AUDIT_PAGE));

      await expect(asOwner(() => client.listAuditLog({ limit: 50 }))).rejects.toMatchObject({
        problem: { status: 503, code: 'upstream.failed' },
      });
    });

    it('answers 503 upstream.unavailable with a delay while organization-service does not serve the route', async () => {
      answer.mockReturnValue(
        json(404, { type: 'about:blank', title: 'Not Found', status: 404, code: 'http.not-found' }),
      );

      const failure: unknown = await asOwner(() => client.listAuditLog({ limit: 50 })).catch(
        (error: unknown) => error,
      );

      expect(failure).toBeInstanceOf(RetryableProblemException);
      expect((failure as RetryableProblemException).problem).toMatchObject({
        status: 503,
        code: 'upstream.unavailable',
        details: { service: ORGANIZATION_SERVICE },
      });
      expect((failure as RetryableProblemException).retryAfterSeconds).toBe(10);
    });

    it('streams the CSV export with its safe filename', async () => {
      const csv = '"Date";"Auteur";"Action";"Cible";"Adresse IP"\n';
      answer.mockReturnValue(
        new Response(csv, {
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="atelier-nord-audit-log-2026-11-08.csv"',
            'Cache-Control': 'private, no-store',
          },
        }),
      );

      const file = await asOwner(() => client.openAuditLogExport({ category: ['members'] }));
      const chunks: Uint8Array[] = [];
      for await (const chunk of file.content) chunks.push(chunk);

      expect(file.filename).toBe('atelier-nord-audit-log-2026-11-08.csv');
      expect(Buffer.concat(chunks).toString('utf8')).toBe(csv);
      expect(calls[0]?.url).toBe(`${BASE_URL}/internal/v1/audit-log/export?category=members`);
    });

    it('relays the language of the export in the internal query', async () => {
      answer.mockReturnValue(
        new Response('"Date"\n', {
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="atelier-nord-audit-log-2026-11-08.csv"',
            'Cache-Control': 'private, no-store',
          },
        }),
      );

      await asOwner(() => client.openAuditLogExport({ category: ['members'], language: 'fr-FR' }));

      expect(calls[0]?.url).toBe(
        `${BASE_URL}/internal/v1/audit-log/export?category=members&language=fr-FR`,
      );
    });

    it.each([
      ['an unsafe filename', 'attachment; filename="../secret.csv"', 'text/csv'],
      ['another media type', 'attachment; filename="log.csv"', 'application/json'],
      ['no attachment', 'inline', 'text/csv'],
    ])('refuses an export with %s', async (_name, disposition, contentType) => {
      answer.mockReturnValue(
        new Response('x', {
          headers: {
            'Content-Type': contentType,
            'Content-Disposition': disposition,
            'Cache-Control': 'private, no-store',
          },
        }),
      );

      await expect(asOwner(() => client.openAuditLogExport({}))).rejects.toMatchObject({
        problem: { status: 503, code: 'upstream.failed' },
      });
    });

    it('relays the row limit of the export before any byte', async () => {
      answer.mockReturnValue(
        json(422, {
          type: 'about:blank',
          title: 'x',
          status: 422,
          code: 'audit-log.export-row-limit-reached',
          details: { maxRows: 10000 },
        }),
      );

      await expect(asOwner(() => client.openAuditLogExport({}))).rejects.toMatchObject({
        problem: {
          status: 422,
          code: 'audit-log.export-row-limit-reached',
          details: { maxRows: 10000 },
        },
      });
    });
  });

  describe('invitation link', () => {
    const privateLink = (status: number): Response =>
      Response.json(ATELIER_NORD_LINK, {
        status,
        headers: { 'Cache-Control': 'private, no-store' },
      });

    it('reads, creates, regenerates and disables the link with the key relayed unchanged', async () => {
      answer.mockReturnValueOnce(privateLink(200));
      await expect(asOwner(() => client.getInvitationLink())).resolves.toEqual(ATELIER_NORD_LINK);
      answer.mockReturnValueOnce(privateLink(201));
      await asOwner(() => client.createInvitationLink({ validityDays: 7 }, 'create-key'));
      answer.mockReturnValueOnce(privateLink(200));
      await asOwner(() => client.regenerateInvitationLink('regenerate-key'));
      answer.mockReturnValueOnce(new Response(null, { status: 204 }));
      await asOwner(() => client.disableInvitationLink());

      expect(calls.map((call) => [call.method, call.url, call.idempotencyKey])).toEqual([
        ['GET', `${BASE_URL}/internal/v1/organization/invitation-link`, null],
        ['POST', `${BASE_URL}/internal/v1/organization/invitation-link`, 'create-key'],
        [
          'POST',
          `${BASE_URL}/internal/v1/organization/invitation-link/regenerate`,
          'regenerate-key',
        ],
        ['DELETE', `${BASE_URL}/internal/v1/organization/invitation-link`, null],
      ]);
      expect(calls[1]?.body).toEqual({ validityDays: 7 });
      expect(calls[2]?.body).toEqual({});
    });

    it('retries a keyed creation once after a 503, as its key makes the repeat replay', async () => {
      answer
        .mockReturnValueOnce(new Response(null, { status: 503 }))
        .mockReturnValue(privateLink(201));

      await asOwner(() => client.createInvitationLink({}, 'create-key'));

      expect(calls.map((call) => call.idempotencyKey)).toEqual(['create-key', 'create-key']);
    });

    it('inspects a token as the actor anonymous, without an organization', async () => {
      answer.mockReturnValue(Response.json(ATELIER_NORD_LINK_PREVIEW));

      await expect(
        asOwner(() => client.inspectInvitationLink(ATELIER_NORD_LINK.token)),
      ).resolves.toEqual(ATELIER_NORD_LINK_PREVIEW);
      expect(calls[0]).toMatchObject({
        method: 'POST',
        url: `${BASE_URL}/internal/v1/invitation-links/inspection`,
        body: { token: ATELIER_NORD_LINK.token },
        principal: { actor: { type: 'anonymous', id: null }, organizationId: null },
      });
    });

    it('accepts a link for the user, without retrying a 503', async () => {
      answer.mockReturnValue(new Response(null, { status: 503 }));

      await expect(
        asOwner(() => client.acceptInvitationLink(CAMILLE.id, ATELIER_NORD_LINK.token)),
      ).rejects.toMatchObject({ problem: { status: 503 } });
      expect(calls).toHaveLength(1);
      expect(calls[0]?.url).toBe(
        `${BASE_URL}/internal/v1/users/${CAMILLE.id}/invitation-links/acceptance`,
      );
      expect(calls[0]?.principal).toMatchObject({
        actor: OWNER.actor,
        organizationId: null,
        role: null,
      });
    });

    it('refuses to sign an account call without a verified user', async () => {
      await expect(
        client.acceptInvitationLink(CAMILLE.id, ATELIER_NORD_LINK.token),
      ).rejects.toThrow('acceptInvitationLinkInternal needs the verified user of the request.');
      expect(calls).toHaveLength(0);
    });

    it('relays 404 invitation-link.not-found as it is, the route being served', async () => {
      answer.mockReturnValue(
        json(404, {
          type: 'about:blank',
          title: 'x',
          status: 404,
          code: 'invitation-link.not-found',
        }),
      );

      const failure: unknown = await asOwner(() => client.getInvitationLink()).catch(
        (error: unknown) => error,
      );

      expect(failure).not.toBeInstanceOf(RetryableProblemException);
      expect((failure as ProblemException).problem.code).toBe('invitation-link.not-found');
    });
  });

  describe('deletions that act on the current link or transfer', () => {
    it.each([
      ['the disabling of the invitation link', (): Promise<void> => client.disableInvitationLink()],
      ['the cancellation of the transfer', (): Promise<void> => client.cancelOwnershipTransfer()],
    ])(
      'never repeats %s whose answer was lost, so a newer one is never deleted',
      async (_name, call) => {
        answer
          .mockImplementationOnce(() => {
            throw new TypeError('fetch failed', {
              cause: Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }),
            });
          })
          .mockReturnValueOnce(new Response(null, { status: 503 }));

        await expect(asOwner(call)).rejects.toMatchObject({ problem: { status: 503 } });
        await expect(asOwner(call)).rejects.toMatchObject({ problem: { status: 503 } });
        expect(calls.map((recorded) => recorded.method)).toEqual(['DELETE', 'DELETE']);
      },
    );
  });

  describe('transfer of ownership', () => {
    it('relays the key and If-Match of a request and retries it once after a 503', async () => {
      answer
        .mockReturnValueOnce(new Response(null, { status: 503 }))
        .mockReturnValue(Response.json(PENDING_TRANSFER, { status: 201 }));

      await expect(
        asOwner(() =>
          client.requestOwnershipTransfer({ memberId: INES.id }, 'transfer-key', '"3"'),
        ),
      ).resolves.toEqual(PENDING_TRANSFER);
      expect(calls).toHaveLength(2);
      expect(calls[1]).toMatchObject({
        method: 'POST',
        url: `${BASE_URL}/internal/v1/organization/ownership-transfer`,
        body: { memberId: INES.id },
        idempotencyKey: 'transfer-key',
        ifMatch: '"3"',
      });
    });

    it('reads and cancels the transfer of the organization', async () => {
      answer.mockReturnValueOnce(Response.json(PENDING_TRANSFER));
      await asOwner(() => client.getOwnershipTransfer());
      answer.mockReturnValueOnce(new Response(null, { status: 204 }));
      await asOwner(() => client.cancelOwnershipTransfer());

      expect(calls.map((call) => call.method)).toEqual(['GET', 'DELETE']);
    });

    it('lists, accepts and declines the transfers of the user, never retrying an answer', async () => {
      answer.mockReturnValueOnce(Response.json(RECEIVED_TRANSFERS));
      await asOwner(() => client.listReceivedOwnershipTransfers(INES.userId, { limit: 10 }));
      answer.mockReturnValueOnce(new Response(null, { status: 503 }));
      await expect(
        asOwner(() => client.acceptOwnershipTransfer(INES.userId, PENDING_TRANSFER.id)),
      ).rejects.toMatchObject({ problem: { status: 503 } });
      answer.mockReturnValueOnce(new Response(null, { status: 204 }));
      await asOwner(() => client.declineOwnershipTransfer(INES.userId, PENDING_TRANSFER.id));

      for (const call of calls) {
        expect(call.principal).toMatchObject({
          actor: OWNER.actor,
          organizationId: null,
          role: null,
        });
      }
      expect(calls.map((call) => [call.method, call.url])).toEqual([
        ['GET', `${BASE_URL}/internal/v1/users/${INES.userId}/ownership-transfers?limit=10`],
        [
          'POST',
          `${BASE_URL}/internal/v1/users/${INES.userId}/ownership-transfers/${PENDING_TRANSFER.id}/accept`,
        ],
        [
          'POST',
          `${BASE_URL}/internal/v1/users/${INES.userId}/ownership-transfers/${PENDING_TRANSFER.id}/decline`,
        ],
      ]);
    });

    it('answers 503 upstream.unavailable while organization-service has not enabled the transfer', async () => {
      answer.mockReturnValue(
        json(404, { type: 'about:blank', title: 'Not Found', status: 404, code: 'http.not-found' }),
      );

      await expect(
        asOwner(() => client.listReceivedOwnershipTransfers(INES.userId, { limit: 10 })),
      ).rejects.toMatchObject({
        problem: {
          status: 503,
          code: 'upstream.unavailable',
          details: { service: ORGANIZATION_SERVICE },
        },
      });
    });
  });

  describe('deletion of the organization', () => {
    const SCHEDULED = {
      id: '019a7a10-2b3c-7d4e-8f5a-6b7c8d9e0f11',
      deleteAt: '2027-01-01T10:00:00Z',
    };
    const PRIVATE = { 'Cache-Control': 'private, no-store' };

    it('counts the members of the organization of the context and checks the private cache policy', async () => {
      answer.mockReturnValueOnce(Response.json({ members: 16, guests: 2 }, { headers: PRIVATE }));

      await expect(asOwner(() => client.getOrganizationDeletionImpact())).resolves.toEqual({
        members: 16,
        guests: 2,
      });
      expect(calls[0]).toMatchObject({
        method: 'GET',
        url: `${BASE_URL}/internal/v1/organization/deletion-impact`,
        principal: { organizationId: ATELIER_NORD_ID, role: 'owner' },
      });

      answer.mockReturnValueOnce(Response.json({ members: 16, guests: 2 }));
      await expect(asOwner(() => client.getOrganizationDeletionImpact())).rejects.toMatchObject({
        problem: { status: 503, code: 'upstream.failed' },
      });
    });

    it('schedules once with the key and If-Match relayed, never retrying a 503', async () => {
      answer.mockReturnValueOnce(new Response(null, { status: 503 }));
      await expect(
        asOwner(() =>
          client.scheduleOrganizationDeletion({ confirmationName: 'Atelier Nord' }, 'key-1', '"7"'),
        ),
      ).rejects.toMatchObject({ problem: { status: 503 } });
      answer.mockReturnValueOnce(Response.json(SCHEDULED, { status: 202 }));
      await expect(
        asOwner(() =>
          client.scheduleOrganizationDeletion(
            { confirmationName: 'Atelier Nord' },
            'key-1',
            undefined,
          ),
        ),
      ).resolves.toEqual(SCHEDULED);

      expect(calls).toHaveLength(2);
      expect(calls[0]).toMatchObject({
        method: 'POST',
        url: `${BASE_URL}/internal/v1/organization/deletion`,
        body: { confirmationName: 'Atelier Nord' },
        idempotencyKey: 'key-1',
        ifMatch: '"7"',
      });
      expect(calls[1]?.ifMatch).toBeNull();
    });

    it('lists and cancels the deletions of the user without an organization, never retrying the cancellation', async () => {
      answer.mockReturnValueOnce(Response.json({ items: [], nextCursor: null }));
      await asOwner(() => client.listOwnedOrganizationDeletions(CAMILLE.id, { limit: 10 }));
      answer.mockReturnValueOnce(new Response(null, { status: 503 }));
      await expect(
        asOwner(() => client.cancelOrganizationDeletion(CAMILLE.id, SCHEDULED.id)),
      ).rejects.toMatchObject({ problem: { status: 503 } });
      answer.mockReturnValueOnce(new Response(null, { status: 204 }));
      await asOwner(() => client.cancelOrganizationDeletion(CAMILLE.id, SCHEDULED.id));

      expect(calls.map((call) => [call.method, call.url])).toEqual([
        ['GET', `${BASE_URL}/internal/v1/users/${CAMILLE.id}/organization-deletions?limit=10`],
        [
          'POST',
          `${BASE_URL}/internal/v1/users/${CAMILLE.id}/organization-deletions/${SCHEDULED.id}/cancellation`,
        ],
        [
          'POST',
          `${BASE_URL}/internal/v1/users/${CAMILLE.id}/organization-deletions/${SCHEDULED.id}/cancellation`,
        ],
      ]);
      for (const call of calls) {
        expect(call.principal).toMatchObject({
          actor: OWNER.actor,
          organizationId: null,
          role: null,
        });
      }
    });

    it('relays 404 organization-deletion.not-found as it is, the route being served', async () => {
      answer.mockReturnValue(
        json(404, {
          type: 'about:blank',
          title: 'Not Found',
          status: 404,
          code: 'organization-deletion.not-found',
        }),
      );

      await expect(
        asOwner(() => client.cancelOrganizationDeletion(CAMILLE.id, SCHEDULED.id)),
      ).rejects.toMatchObject({
        problem: { status: 404, code: 'organization-deletion.not-found' },
      });
    });

    it.each([
      [
        'getOrganizationDeletionImpact',
        (c: OrganizationServiceClient) => c.getOrganizationDeletionImpact(),
      ],
      [
        'scheduleOrganizationDeletion',
        (c: OrganizationServiceClient) =>
          c.scheduleOrganizationDeletion({ confirmationName: 'Atelier Nord' }, 'key-2', undefined),
      ],
      [
        'listOwnedOrganizationDeletions',
        (c: OrganizationServiceClient) =>
          c.listOwnedOrganizationDeletions(CAMILLE.id, { limit: 5 }),
      ],
      [
        'cancelOrganizationDeletion',
        (c: OrganizationServiceClient) => c.cancelOrganizationDeletion(CAMILLE.id, SCHEDULED.id),
      ],
    ])(
      'answers 503 upstream.unavailable with a delay while organization-service has not enabled %s',
      async (_name, run) => {
        answer.mockReturnValue(
          json(404, {
            type: 'about:blank',
            title: 'Not Found',
            status: 404,
            code: 'http.not-found',
          }),
        );

        const failure: unknown = await asOwner<unknown>(() => run(client)).catch(
          (error: unknown) => error,
        );

        expect(failure).toBeInstanceOf(RetryableProblemException);
        expect(failure).toMatchObject({
          retryAfterSeconds: 10,
          problem: {
            status: 503,
            code: 'upstream.unavailable',
            details: { service: ORGANIZATION_SERVICE },
          },
        });
      },
    );
  });
});
