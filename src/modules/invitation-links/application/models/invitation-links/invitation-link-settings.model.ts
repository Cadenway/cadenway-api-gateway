/**
 * Interface InvitationLinkSettings
 *
 * @description
 * The settings of a new invitation link, as the public validator accepted them. A member left out
 * takes the default organization-service gives it (`member`, 7 days, anybody).
 */
export interface InvitationLinkSettings {
  // #region Properties
  /** The role the link grants, `member` only today. */
  readonly role?: 'member';

  /** How many days the link works, `1`, `7` or `30`. */
  readonly validityDays?: 1 | 7 | 30;

  /** The address domain the link is kept to, or `null` for anybody. */
  readonly allowedEmailDomain?: string | null;
  // #endregion
}
