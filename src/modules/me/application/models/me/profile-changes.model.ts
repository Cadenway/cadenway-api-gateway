/**
 * Interface ProfileChanges
 *
 * @description
 * A JSON Merge Patch of the profile of an account: a member left out is unchanged, `null` clears
 * `displayName` or `jobTitle`. identity-service checks and applies it.
 */
export interface ProfileChanges {
  // #region Properties
  /**
   * Property name
   *
   * @description
   * Full name ("Nom complet"), as typed.
   *
   * @type {string | undefined}
   * @readonly
   */
  readonly name?: string;

  /**
   * Property displayName
   *
   * @description
   * Name used for the mentions ("Nom affiché"); `null` clears it.
   *
   * @type {string | null | undefined}
   * @readonly
   */
  readonly displayName?: string | null;

  /**
   * Property jobTitle
   *
   * @description
   * Job title ("Poste"); `null` clears it.
   *
   * @type {string | null | undefined}
   * @readonly
   */
  readonly jobTitle?: string | null;

  /**
   * Property timeZone
   *
   * @description
   * IANA time zone name ("Fuseau horaire"), checked by identity-service.
   *
   * @type {string | undefined}
   * @readonly
   */
  readonly timeZone?: string;

  /**
   * Property language
   *
   * @description
   * Language of the account and of its emails ("Langue").
   *
   * @type {'fr' | 'en' | 'de' | 'es' | undefined}
   * @readonly
   */
  readonly language?: 'fr' | 'en' | 'de' | 'es';

  /**
   * Property dateFormat
   *
   * @description
   * Preference "Format de date"; never `null`.
   *
   * @type {'numeric' | 'abbreviated' | 'iso' | undefined}
   * @readonly
   */
  readonly dateFormat?: 'numeric' | 'abbreviated' | 'iso';

  /**
   * Property weekStart
   *
   * @description
   * Preference "Début de semaine"; never `null`.
   *
   * @type {'monday' | 'sunday' | 'saturday' | undefined}
   * @readonly
   */
  readonly weekStart?: 'monday' | 'sunday' | 'saturday';

  /**
   * Property listDensity
   *
   * @description
   * Preference "Densité des listes"; never `null`.
   *
   * @type {'compact' | 'standard' | 'comfortable' | undefined}
   * @readonly
   */
  readonly listDensity?: 'compact' | 'standard' | 'comfortable';

  /**
   * Property reducedMotion
   *
   * @description
   * Preference "Réduire les animations"; never `null`.
   *
   * @type {boolean | undefined}
   * @readonly
   */
  readonly reducedMotion?: boolean;

  /**
   * Property singleKeyShortcuts
   *
   * @description
   * Preference "Raccourcis à une touche"; never `null`.
   *
   * @type {boolean | undefined}
   * @readonly
   */
  readonly singleKeyShortcuts?: boolean;
  // #endregion
}
