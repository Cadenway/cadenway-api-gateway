/**
 * Type OrganizationDeletionAuthorization
 *
 * @description
 * The outcome of the checks the gateway makes itself: `role-forbidden` for a caller who is not
 * the owner, before any question of recent authentication.
 *
 * @type {'allowed' | 'role-forbidden'}
 */
export type OrganizationDeletionAuthorization = 'allowed' | 'role-forbidden';
