import type { InvitationLinkSettings } from '../../../../models/invitation-links/invitation-link-settings.model.js';
import type { OrganizationServiceDocument } from '../../../../models/organization-service/organization-service-document.model.js';

/**
 * Interface InvitationLinkRegistry
 *
 * @description
 * Outgoing port of the invitation link routes: the reusable invitation link organization-service
 * keeps for each organization, and joining with it. The routes of the current organization act on
 * the organization of the internal token, as its user; the inspection is made for nobody
 * (`anonymous`); the acceptance names the user the introspection returned. organization-service
 * decides every rule (roles, token, expiry, domain, seats).
 *
 * Every method rejects with a `ProblemException`: the client error of organization-service with
 * its `code` and `details`, or `503 upstream.*` when it cannot answer, answers outside its
 * contract or does not serve the route yet (`upstream.unavailable` with a retry delay).
 */
export interface InvitationLinkRegistry {
  // #region Methods
  /**
   * Method getInvitationLink
   *
   * @description
   * `GET /internal/v1/organization/invitation-link`.
   *
   * @returns {Promise<OrganizationServiceDocument>} The link, with its token.
   */
  getInvitationLink(): Promise<OrganizationServiceDocument>;

  /**
   * Method createInvitationLink
   *
   * @description
   * `POST /internal/v1/organization/invitation-link`, with the `Idempotency-Key` relayed
   * unchanged: a repeat replays the original answer and rotates nothing.
   *
   * @param {InvitationLinkSettings} settings - The settings of the new link.
   * @param {string} idempotencyKey - `Idempotency-Key` of the request.
   * @returns {Promise<OrganizationServiceDocument>} The new link.
   */
  createInvitationLink(
    settings: InvitationLinkSettings,
    idempotencyKey: string,
  ): Promise<OrganizationServiceDocument>;

  /**
   * Method disableInvitationLink
   *
   * @description
   * `DELETE /internal/v1/organization/invitation-link`.
   *
   * @returns {Promise<void>} Resolves once there is no link.
   */
  disableInvitationLink(): Promise<void>;

  /**
   * Method regenerateInvitationLink
   *
   * @description
   * `POST /internal/v1/organization/invitation-link/regenerate`, with the `Idempotency-Key`
   * relayed unchanged.
   *
   * @param {string} idempotencyKey - `Idempotency-Key` of the request.
   * @returns {Promise<OrganizationServiceDocument>} The link with its new token.
   */
  regenerateInvitationLink(idempotencyKey: string): Promise<OrganizationServiceDocument>;

  /**
   * Method inspectInvitationLink
   *
   * @description
   * `POST /internal/v1/invitation-links/inspection` as the actor `anonymous`.
   *
   * @param {string} token - The token of the link, as the browser sent it.
   * @returns {Promise<OrganizationServiceDocument>} The organization of a working link.
   */
  inspectInvitationLink(token: string): Promise<OrganizationServiceDocument>;

  /**
   * Method acceptInvitationLink
   *
   * @description
   * `POST /internal/v1/users/{userId}/invitation-links/acceptance`.
   *
   * @param {string} userId - Id of the account of the session.
   * @param {string} token - The token of the link, as the browser sent it.
   * @returns {Promise<OrganizationServiceDocument>} The organization joined.
   */
  acceptInvitationLink(userId: string, token: string): Promise<OrganizationServiceDocument>;
  // #endregion
}
