/**
 * Type OrganizationDeletionImpactPart
 *
 * @description
 * A part of the deletion impact that a secondary service may fail to give: `content` (the spaces
 * and tasks of task-service) or `storage` (the bytes of files of billing-service).
 *
 * @type {'content' | 'storage'}
 */
export type OrganizationDeletionImpactPart = 'content' | 'storage';
