/**
 * Type OrganizationServiceDocument
 *
 * @description
 * A JSON answer of organization-service that its client checked against the internal contract.
 * The application relays it as it is; the HTTP layer maps it through the public validator of the
 * operation. An invitation link holds its token: it is never logged.
 *
 * @type {object}
 */
export type OrganizationServiceDocument = object;
