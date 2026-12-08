import type { CreateOrganizationInput } from './create-organization.input.js';
import type { CreateOrganizationOutput } from './create-organization.output.js';
import type { OrganizationRegistry } from '../../../../ports/outbound/organization-service/organizations/organization-registry.port.js';

/**
 * Class CreateOrganization
 *
 * @description
 * Creates an organization owned by the caller, with its invitations, through organization-service. The session does not move to it.
 */
export class CreateOrganization {
  // #region Properties
  /**
   * Property registry
   *
   * @description
   * The organizations of organization-service.
   *
   * @type {OrganizationRegistry}
   * @readonly
   */
  private readonly registry: OrganizationRegistry;
  // #endregion

  // #region Constructor
  /**
   * Constructor
   *
   * @description
   * Binds the outbound port of the operation.
   *
   * @param {OrganizationRegistry} registry - The organizations of organization-service.
   * @constructor
   */
  public constructor(registry: OrganizationRegistry) {
    this.registry = registry;
  }
  // #endregion

  // #region Methods
  /**
   * Method execute
   *
   * @description
   * Creates the organization. A creation with an `Idempotency-Key` goes to the keyed creation of
   * organization-service, which records and replays it; one without keeps the plain creation. A
   * key is never dropped and never sent to the plain creation.
   *
   * @param {CreateOrganizationInput} input - The organization to create and the optional key.
   * @returns {Promise<CreateOrganizationOutput>} The organization and the outcome of each address.
   */
  public execute(input: CreateOrganizationInput): Promise<CreateOrganizationOutput> {
    const { idempotencyKey, ...creation } = input;
    return idempotencyKey === undefined
      ? this.registry.createOrganization(creation)
      : this.registry.createOrganizationKeyed(creation, idempotencyKey);
  }
  // #endregion
}
