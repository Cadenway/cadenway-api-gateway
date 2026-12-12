import {
  ProblemException,
  toProblem,
  type ProblemInit,
  type ProblemStatus,
} from '@cadenway/nest-common';

/**
 * Constant PROBLEM_TITLES
 *
 * @description
 * English `title` of the public problems, by `code`, taken from the problem examples of every
 * public spec of `@cadenway/contracts` (`openapi/public/`), which writes every title in English
 * since 0.69.1. The web application shows the person its own copy, chosen by the stable `code`
 * (its `fr` translation included), never this title. Every other code keeps the English reason
 * phrase of its status, which `ProblemException` fills in. The text is the same for every
 * occurrence of a code; the punctuation is the contract's, character for character.
 *
 * @type {ReadonlyMap<string, string>}
 */
export const PROBLEM_TITLES: ReadonlyMap<string, string> = new Map<string, string>([
  ['auth.email-taken', 'An account already uses this address.'],
  ['auth.terms-not-accepted', 'Accept the terms to create your account.'],
  ['auth.password-too-short', 'The password must have at least 12 characters.'],
  [
    'auth.password-compromised',
    'This password appears among leaked passwords: choose another one.',
  ],
  ['auth.code-invalid', 'Incorrect or expired code: check the latest email you received.'],
  ['auth.code-expired', 'Incorrect or expired code: check the latest email you received.'],
  [
    'auth.sign-up-replaced',
    'Another sign-up was made with this address: start your sign-up again.',
  ],
  ['auth.invalid-credentials', 'Incorrect email or password.'],
  ['auth.email-not-verified', 'Confirm your email address to sign in.'],
  ['auth.account-locked', 'Too many failed attempts.'],
  ['auth.code-throttled', 'A code was just sent: wait before asking for a new one.'],
  ['auth.session-required', 'Sign in to continue.'],
  ['auth.session-expired', 'Session expired'],
  ['auth.api-token-invalid', 'Invalid, expired or revoked API token.'],
  ['auth.api-token-not-accepted', 'This request does not accept an API token.'],
  ['auth.scope-missing', 'This token does not have the scope this request needs.'],
  ['request.version-mismatch', 'This information changed in the meantime: reload the page.'],
  ['rate-limit.exceeded', 'Too many requests: try again in a moment.'],
  ['organization.not-selected', 'Choose an organization to continue.'],
  ['organization.context-changed', 'The active organization changed.'],
  ['organization.role-forbidden', 'Your role does not allow this action.'],
  ['organization.seat-quota-exceeded', 'The seat limit of the plan has been reached.'],
  ['organization.not-found', 'Organization not found.'],
  ['billing.seats-below-usage', 'There are more members than requested seats.'],
  ['billing.usage-exceeds-plan', 'Usage exceeds the limits of the Free plan.'],
  ['organization.slug-taken', 'This address is already used by another organization.'],
  ['organization.slug-invalid', 'The address must have at least 2 characters.'],
  ['organization.slug-reserved', 'This address is reserved: choose another one.'],
  ['user.not-synchronized', 'Your account is being prepared: try again in a moment.'],
  ['member.not-found', 'Member not found.'],
  [
    'member.owner-protected',
    'The owner of the organization can neither be removed nor change role.',
  ],
  ['invitation.not-found', 'Invitation not found.'],
  ['invitation.email-mismatch', 'This invitation was sent to another email address.'],
  ['invitation.revoked', 'This invitation was cancelled.'],
  ['invitation.answered', 'You have already answered this invitation.'],
  [
    'invitation.expired',
    'This invitation has expired: ask an administrator of the organization for a new one.',
  ],
  ['invitation.resend-throttled', 'This invitation was just resent: try again in an hour.'],
  ['invitation.daily-limit-reached', 'Invitation limit reached for today: try again later.'],
  ['invitation-link.not-found', 'This invitation link no longer works: ask for a new one.'],
  [
    'invitation-link.expired',
    'This invitation link has expired: ask an administrator of the organization for a new one.',
  ],
  [
    'invitation-link.replay-superseded',
    'This invitation link was replaced in the meantime: reload the page.',
  ],
  ['ownership-transfer.not-found', 'Transfer request not found.'],
  [
    'ownership-transfer.replay-superseded',
    'This transfer request changed in the meantime: reload the page.',
  ],
  [
    'ownership-transfer.recipient-ineligible',
    'Only an administrator or a member can become the owner.',
  ],
  ['organization.deletion-scheduled', 'The deletion of this organization is already scheduled.'],
  [
    'organization.deletion-replay-superseded',
    'This deletion changed in the meantime: reload the page.',
  ],
  [
    'organization.deletion-confirmation-mismatch',
    'Type the exact name of the organization to confirm.',
  ],
  ['organization-deletion.not-found', 'This deletion can no longer be cancelled.'],
  ['audit-log.export-row-limit-reached', 'The log exceeds the export limit: shorten the period.'],
  ['api-token.not-found', 'Token not found.'],
  ['auth.reset-throttled', 'A link was just sent: wait before asking for a new one.'],
  ['auth.reset-link-expired', 'This link has expired'],
  ['auth.password-incorrect', 'Incorrect password.'],
  ['auth.reauthentication-required', 'Confirm your identity to continue.'],
  ['auth.federated-sign-in-refused', 'Sign-in through this provider failed.'],
  ['auth.provider-not-enabled', 'This sign-in provider is not available.'],
  [
    'auth.provider-already-linked',
    'An account of this provider is already linked to your account.',
  ],
  [
    'auth.provider-account-linked-elsewhere',
    'This account is already linked to another Cadenway account.',
  ],
  ['auth.provider-link-expired', 'The link expired: start again.'],
  ['auth.provider-link-cancelled', 'The link was cancelled.'],
  ['auth.provider-link-failed', 'Linking this provider failed: try again.'],
  ['sign-in-provider.not-found', 'This provider is not linked to your account.'],
  ['auth.last-sign-in-method', 'Keep at least one method: password or linked provider.'],
  ['auth.email-unchanged', 'This is already your current address: enter the new one.'],
  ['account.organization-owner', 'Each organization you own must first have another owner.'],
  ['session.not-found', 'Session not found.'],
  ['auth.challenge-expired', 'The verification expired: sign in again.'],
  ['auth.two-step-code-invalid', 'Incorrect or already used code.'],
  ['auth.security-key-refused', 'Security key not recognized: try again or choose another method.'],
  ['auth.two-step-locked', 'Too many failed attempts: try again in 15 minutes.'],
  ['auth.two-step-not-enabled', 'Turn on two-step verification first.'],
  ['auth.two-step-setup-expired', 'The setup expired: start again.'],
  [
    'auth.security-key-limit-reached',
    'Maximum number of security keys reached: remove one to add another.',
  ],
  [
    'auth.mfa-required-by-organization',
    'An organization you belong to requires two-step verification: it cannot be turned off.',
  ],
  [
    'organization.mfa-required',
    'This organization requires two-step verification: set it up from your account.',
  ],
  ['security-key.not-found', 'Security key not found.'],
  ['space.not-found', 'Space not found.'],
  ['space.prefix-taken', 'This prefix is already used by another space.'],
  ['space.visibility-forbidden', 'Only the space owner and the administrators change its privacy.'],
  ['space.status-required', 'This status is required: it cannot be hidden.'],
  ['list.not-found', 'List not found.'],
  ['list.sprint-dates-invalid', 'The end must follow the start.'],
  ['task.not-found', 'Task not found.'],
  ['task.status-hidden', 'This status is no longer used in this space.'],
  [
    'task.cancel-reason-required',
    'Say why: the reason stays visible on the task and in the reports.',
  ],
  ['task.assignee-invalid', 'Only members of the organization can be assigned.'],
  ['task.assignee-limit-reached', '20 people at most per task.'],
  ['task.start-date-invalid', 'The start must come before the due date.'],
  ['task.list-invalid', 'This list does not exist or you cannot access it.'],
  ['task.parent-invalid', 'A task cannot become a subtask of itself or of its subtasks.'],
  [
    'task.subtask-depth-exceeded',
    'Maximum depth reached: 3 levels (task, subtask, sub-subtask). Use the checklist for more detail.',
  ],
  ['task.subtask-limit-reached', '25 subtasks at most: split it into several tasks instead.'],
  ['task.label-limit-reached', '20 labels at most per task.'],
  ['task.checklist-limit-reached', '100 items at most per checklist.'],
  ['checklist-item.not-found', 'Checklist item not found.'],
  ['access.role-insufficient', 'This action requires the “Can edit” right.'],
  ['space.manage-forbidden', 'Only the space owner and the administrators share and delete it.'],
  ['access.grantee-invalid', 'This person is not part of the organization: invite them first.'],
  ['access.guest-space-forbidden', 'Guests only have access to specific lists.'],
  ['access.owner-unchangeable', 'The access of the space owner cannot be changed.'],
  ['access.grant-limit-reached', '200 people at most per space or per list.'],
  ['access-request.not-found', 'Access request not found.'],
  ['access-request.already-decided', 'This access request has already been answered.'],
  ['access-request.limit-reached', 'Too many access requests: try again later.'],
  ['task.archived', 'This task is archived: restore it from the Archives to change it.'],
  ['task.trashed', 'This task has been deleted'],
  ['template.not-found', 'Template not found.'],
  ['template.source-restricted', 'This template cannot be shared in this space.'],
  ['template.limit-reached', 'The template limit has been reached.'],
  ['favorite.target-not-found', 'This item cannot be found.'],
  ['favorite.not-found', 'Favorite not found.'],
  ['favorite.already-exists', 'This item is already in your favorites.'],
  ['favorite.limit-reached', 'The favorite limit has been reached.'],
  ['saved-view.not-found', 'View not found.'],
  ['saved-view.list-archived', 'This list is archived.'],
  ['saved-view.limit-reached', 'The view limit has been reached.'],
  ['mention.recipient-invalid', 'The person mentioned is unavailable.'],
  ['milestone.status-invalid', 'This status does not suit a milestone.'],
  ['milestone.dates-invalid', 'The milestone dates are invalid.'],
  ['recurrence.date-out-of-range', 'The date of the next occurrence is invalid.'],
  ['recurrence.already-spawned', 'This recurrence has already created an occurrence.'],
  ['trash-entry.not-restorable-yet', 'This item cannot be restored yet.'],
  ['list.duplicate-limit-reached', 'This list holds too many tasks to duplicate.'],
  ['bulk.expansion-limit-reached', 'The task limit has been reached.'],
  ['dependency.not-found', 'Dependency not found.'],
  ['dependency.already-exists', 'This dependency already exists.'],
  ['dependency.cycle', 'This dependency would create a cycle.'],
  ['dependency.limit-reached', 'The dependency limit has been reached.'],
  ['comment.author-required', 'Only the author can edit this comment.'],
  ['comment.not-found', 'Comment not found.'],
  ['time-entry.author-required', 'Only the author can delete this entry'],
  ['time-entry.not-found', 'Time entry not found'],
  ['custom-field.not-found', 'Custom field not found.'],
  ['custom-field.limit-reached', 'A space can hold 30 active custom fields.'],
  ['custom-field.position-invalid', 'Invalid custom field position.'],
  ['custom-field.sprint-points-invalid', 'This field cannot be used for sprint points.'],
  ['custom-field.value-invalid', 'Invalid custom field value.'],
  ['approval.reviewer-required', 'You are not one of the approvers.'],
  ['approval.round-not-found', 'This approval request was not found.'],
  ['approval.milestone-unsupported', 'A milestone cannot be submitted for approval.'],
  ['approval.vote-already-recorded', 'Withdraw your vote before casting another one.'],
  ['approval.reviewer-invalid', 'A chosen person cannot edit this task.'],
  ['onboarding.wizard-closed', 'Wizard already closed.'],
  ['onboarding.checklist-unavailable', 'Getting started checklist unavailable.'],
  ['goal.not-found', 'Goal not found.'],
  ['goal.result-not-found', 'Key result not found.'],
  ['goal.owner-ineligible', 'The chosen owner cannot read this goal.'],
  ['goal.due-date-outside-quarter', 'The due date must fall within the quarter.'],
  ['goal.result-target-invalid', 'The target of this result is unavailable.'],
  ['goal.result-limit-reached', 'This goal has reached its key result limit.'],
  ['goal.result-patch-invalid', 'This change does not suit the result type.'],
  ['list.export-row-limit-reached', 'The list exceeds the export limit.'],
  ['intake-form.not-found', 'Form not found'],
  ['intake-form.list-archived', 'List archived'],
  ['intake-form.defaults-invalid', 'Invalid default values'],
  ['attachment.upload-not-ready', 'The attachment is being checked'],
  ['attachment.storage-quota-exceeded', 'This attachment cannot be received.'],
  ['watcher.recipient-invalid', 'This recipient is unavailable.'],
  ['watcher.limit-reached', 'The watcher limit has been reached.'],
  ['trash-entry.not-found', 'This item is no longer in the trash.'],
  ['trash.tree-too-large', 'The tree holds too many tasks to be moved to the trash.'],
  ['notification.not-found', 'Notification not found.'],
  ['reminder.not-found', 'Reminder not found.'],
  ['reminder.already-completed', 'This reminder is already done.'],
  ['reminder.date-not-in-future', 'Choose a date and a time in the future.'],
  ['import.file-too-large', 'This file exceeds 20 MB.'],
  ['import.already-active', 'An import is already in progress.'],
  ['import.not-cancellable', 'The import can no longer be cancelled.'],
  ['import.not-found', 'Import not found.'],
  ['auth.sso-reauthentication-expired', 'The confirmation expired: start again.'],
  ['auth.sso-reauthentication-failed', 'The confirmation with your SSO failed: try again.'],
  [
    'auth.desktop-handoff-refused',
    'This sign-in link no longer works: sign in again from the desktop application.',
  ],
  ['auth.sso-reauthentication-superseded', 'A newer confirmation with your SSO was started.'],
]);

const siteProblemTitles = new Map<string, string>([
  ['request.invalid', 'Check the information in the form.'],
  ['request.body-too-large', 'The form is too large.'],
  ['idempotency.request-in-progress', 'Your request is being processed.'],
  ['idempotency.key-reused', 'Send this form again.'],
  ['upstream.unavailable', 'The form is temporarily unavailable.'],
]);

/**
 * Constant PROBLEM_STATUSES
 *
 * @description
 * Statuses a problem of the Cadenway contracts may carry, as `ProblemStatus` of
 * `@cadenway/nest-common` lists them.
 *
 * @type {ReadonlySet<number>}
 */
const PROBLEM_STATUSES: ReadonlySet<number> = new Set<number>([
  400, 401, 403, 404, 409, 412, 422, 429, 503,
]);

/**
 * Function isProblemStatus
 *
 * @description
 * Narrows an HTTP status to one a problem of the contracts may carry.
 *
 * @param {number} status - HTTP status.
 * @returns {boolean} `true` for 400, 401, 403, 404, 409, 412, 422, 429 and 503.
 */
export function isProblemStatus(status: number): status is ProblemStatus {
  return PROBLEM_STATUSES.has(status);
}

/**
 * Constant DETAILED_PROBLEM_TITLES
 *
 * @description
 * The English titles the public contracts give a code according to its `details`: the domain an
 * invitation link is kept to, the status of a transfer of ownership that is no longer pending
 * (the contract titles `expired` and `cancelled`; the other statuses keep the reason phrase).
 *
 * @type {ReadonlyMap<string, (details: Readonly<Record<string, unknown>>) => string | undefined>}
 */
export const DETAILED_PROBLEM_TITLES: ReadonlyMap<
  string,
  (details: Readonly<Record<string, unknown>>) => string | undefined
> = new Map<string, (details: Readonly<Record<string, unknown>>) => string | undefined>([
  [
    'invitation-link.email-domain-mismatch',
    (details) =>
      typeof details.allowedEmailDomain === 'string'
        ? `This link is restricted to @${details.allowedEmailDomain} addresses.`
        : undefined,
  ],
  [
    'ownership-transfer.not-pending',
    (details) =>
      details.status === 'expired'
        ? 'This transfer request has expired: ask the owner to renew it.'
        : details.status === 'cancelled'
          ? 'This transfer request was cancelled.'
          : undefined,
  ],
]);

/**
 * Constant OPERATION_PROBLEM_TITLES
 *
 * @description
 * The English titles one operation gives a code instead of the title of the code, keyed by
 * `<operationId> <code>`: the owner's read of the transfer of ownership says that none is pending
 * where the routes of the proposed owner say that the request is not found, a subscription
 * change says that the subscription, not any information, changed in the meantime, and the
 * creation and start of an import say that the rights are missing without naming the space role.
 *
 * @type {ReadonlyMap<string, string>}
 */
export const OPERATION_PROBLEM_TITLES: ReadonlyMap<string, string> = new Map<string, string>([
  ['getOwnershipTransfer ownership-transfer.not-found', 'No pending transfer of ownership.'],
  ['updateBillingSeats request.version-mismatch', 'The subscription changed in the meantime.'],
  ['cancelBillingSeatChange request.version-mismatch', 'The subscription changed in the meantime.'],
  [
    'scheduleBillingPlanChange request.version-mismatch',
    'The subscription changed in the meantime.',
  ],
  ['cancelBillingPlanChange request.version-mismatch', 'The subscription changed in the meantime.'],
  ['createImport access.role-insufficient', 'You do not have the required rights.'],
  ['startImport access.role-insufficient', 'You do not have the required rights.'],
]);

/**
 * Function publicProblem
 *
 * @description
 * Builds the problem the gateway answers to the applications: the English title the code takes from
 * its `details` (`DETAILED_PROBLEM_TITLES`), else the one of `PROBLEM_TITLES`, else the reason
 * phrase of the status. A `title` given in `init` is ignored: the title belongs to the code, never
 * to the thrower, so an internal title never reaches the applications.
 *
 * @param {ProblemInit} init - Status, code and optional members of the problem.
 * @returns {ProblemException} The problem to throw.
 */
export function publicProblem(init: ProblemInit): ProblemException {
  const detailed = DETAILED_PROBLEM_TITLES.get(init.code)?.(init.details ?? {});
  // An undefined title makes `ProblemException` fall back to the reason phrase of the status.
  return new ProblemException({ ...init, title: detailed ?? PROBLEM_TITLES.get(init.code) });
}

/**
 * Function withOperationTitle
 *
 * @description
 * Gives a public problem the title its operation declares for its code
 * (`OPERATION_PROBLEM_TITLES`); any other error is returned as it is.
 *
 * @param {string} operationId - `operationId` of the public operation.
 * @param {unknown} error - The translated error.
 * @returns {unknown} The error, retitled when its operation says so.
 */
export function withOperationTitle(operationId: string, error: unknown): unknown {
  if (!(error instanceof ProblemException)) return error;
  const title = OPERATION_PROBLEM_TITLES.get(`${operationId} ${error.problem.code}`);
  if (title === undefined) return error;
  const { status, code, detail, details } = error.problem;
  return new ProblemException({
    status: status as ProblemStatus,
    code,
    title,
    ...(detail === undefined ? {} : { detail }),
    ...(details === undefined ? {} : { details }),
    cause: error,
  });
}

/** Applies the published Site titles while leaving other Gateway routes on the common titles. */
export function siteFormProblem(error: unknown): unknown {
  const problem = toProblem(error);
  const { status, code } = problem;
  const title = siteProblemTitles.get(code);
  return title === undefined || !isProblemStatus(status)
    ? error
    : new ProblemException({ ...problem, status, title });
}
