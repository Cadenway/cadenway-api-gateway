import {
  baseConfigShape,
  internalTokenSignerConfigShape,
  type BaseConfig,
  type InternalTokenSignerConfig,
} from '@cadenway/nest-common';
import { redisConfigShape, type RedisConfig } from '@cadenway/nest-common/redis';
import { messagingConfigShape, type MessagingConfig } from '@cadenway/nest-messaging';
import { z } from 'zod';

/**
 * Interface AppConfig
 *
 * @description
 * Validated environment of the gateway. Every value comes from the environment and is checked once
 * at start-up: a missing or invalid variable stops the process with a `ConfigError` that names the
 * variable and never prints its value.
 *
 * Besides the variables of every Cadenway backend (`NODE_ENV`, `PORT`, `LOG_LEVEL`, `LOG_PRETTY`),
 * the gateway signs the internal token of the calls it makes (`INTERNAL_TOKEN_ISSUER`,
 * `INTERNAL_TOKEN_PRIVATE_JWK`) and verifies none: it authenticates the applications itself.
 * `REDIS_URL` (`redisConfigShape` of `@cadenway/nest-common/redis`) is the Redis that holds the
 * rate-limit counters, per credential and per client address, and nothing else for the gateway.
 * The private part of `INTERNAL_TOKEN_PRIVATE_JWK` also keys the hash of the client addresses in
 * those counters. `API_USAGE_METERING_ENABLED` turns on the metering of the personal API token
 * calls (`api-usage.recorded.v1`); only then does the gateway connect to NATS, with `NATS_URL`,
 * `NATS_USER` and `NATS_PASSWORD` (`messagingConfigShape` of `@cadenway/nest-messaging`), and
 * only then is `NATS_URL` required. `API_CALLS_QUOTA_ENFORCED` turns on the refusal of the
 * personal API token requests once the monthly API call allowance is used up, and requires
 * `API_USAGE_METERING_ENABLED`.
 */
export interface AppConfig
  extends BaseConfig, InternalTokenSignerConfig, RedisConfig, Omit<MessagingConfig, 'NATS_URL'> {
  // #region Properties
  /**
   * Property API_USAGE_METERING_ENABLED
   *
   * @description
   * Counts the requests authenticated by a personal API token that pass authentication and the
   * per-minute rate limit, and publishes them as `api-usage.recorded.v1` for Billing. `false` by
   * default: the gateway then opens no NATS connection and starts without a broker. Read from
   * `true` or `false`.
   *
   * @type {boolean}
   * @readonly
   */
  readonly API_USAGE_METERING_ENABLED: boolean;

  /**
   * Property API_CALLS_QUOTA_ENFORCED
   *
   * @description
   * Refuses the requests authenticated by a personal API token with `429
   * quota.api-calls-exceeded` once Billing reports the monthly API call allowance of their
   * organization used up (`getBillingQuotaStatusInternal`, kept 60 seconds per organization).
   * `false` by default: the gateway then never reads a quota status. Read from `true` or `false`;
   * `true` requires `API_USAGE_METERING_ENABLED` to be `true`, since Billing counts only the calls
   * the gateway meters and the allowance could otherwise never be reached.
   *
   * @type {boolean}
   * @readonly
   */
  readonly API_CALLS_QUOTA_ENFORCED: boolean;

  /**
   * Property NATS_URL
   *
   * @description
   * NATS servers of the usage event, such as `nats://nats:4222`; several are separated by commas.
   * Required when `API_USAGE_METERING_ENABLED` is `true`, ignored otherwise.
   *
   * @type {string | undefined}
   * @readonly
   */
  readonly NATS_URL?: string | undefined;

  /**
   * Property ALLOWED_ORIGINS
   *
   * @description
   * Browser origins allowed to call the API with credentials: the web application and the public
   * website, read from a comma-separated list such as
   * `https://app.cadenway.com,https://cadenway.com`. Each entry is an exact origin (scheme, host
   * and optional port; no path, no trailing slash, lowercase), never a wildcard. CORS answers these
   * origins only, and the CSRF check of the session cookie compares `Origin` to the same list.
   *
   * @type {readonly string[]}
   * @readonly
   */
  readonly ALLOWED_ORIGINS: readonly string[];

  /** Fixed browser destination after a successful federated callback. */
  readonly FEDERATED_CONTINUATION_URL?: string | undefined;

  /**
   * Property FEDERATED_LINK_CONTINUATION_URL
   *
   * @description
   * Fixed browser destination after the callback of a flow started to link a sign-in provider to
   * an account (a receipt of intent `link`): `<webapp origin>/account/security/sign-in-providers/continue`.
   * Validated when set: it requires `FEDERATED_CONTINUATION_URL` on the same origin, since a link
   * flow returns through the provider callback of the sign-in. Unset, the link start answers
   * `503 upstream.unavailable` before any flow is created, so no link receipt exists.
   *
   * @type {string | undefined}
   * @readonly
   */
  readonly FEDERATED_LINK_CONTINUATION_URL?: string | undefined;

  /**
   * Fixed browser destination after the SAML callback of a flow started by
   * `POST /v1/auth/reauthentication/sso` (a receipt of `purpose: reauthentication`):
   * `<webapp origin>/auth/reauthentication/continue`. Validated when set: it requires
   * `FEDERATED_CONTINUATION_URL` on the same origin, since the flow returns through the SAML
   * callback of the sign-in. Unset, the start answers `503 upstream.unavailable` before any flow
   * is created, so no re-authentication receipt exists.
   */
  readonly FEDERATED_REAUTHENTICATION_CONTINUATION_URL?: string | undefined;

  /**
   * Fixed browser destination after the SAML callback of a flow started by
   * `POST /v1/auth/desktop/handoffs/approvals/sso` (a receipt of
   * `purpose: desktop-handoff-approval`): `<webapp origin>/auth/desktop/approve/continue`.
   * Validated when set: it requires `FEDERATED_CONTINUATION_URL` on the same origin, since the
   * flow returns through the SAML callback of the sign-in. Unset, the start answers
   * `503 upstream.unavailable` before any flow is created, so no desktop approval receipt exists.
   */
  readonly FEDERATED_DESKTOP_APPROVAL_CONTINUATION_URL?: string | undefined;

  /**
   * Property IDENTITY_SERVICE_URL
   *
   * @description
   * Base URL of cadenway-identity-service on the internal network.
   *
   * @type {string}
   * @readonly
   */
  readonly IDENTITY_SERVICE_URL: string;

  /**
   * Property ORGANIZATION_SERVICE_URL
   *
   * @description
   * Base URL of cadenway-organization-service on the internal network.
   *
   * @type {string}
   * @readonly
   */
  readonly ORGANIZATION_SERVICE_URL: string;

  /**
   * Property BILLING_SERVICE_URL
   *
   * @description
   * Base URL of cadenway-billing-service on the internal network.
   *
   * @type {string}
   * @readonly
   */
  readonly BILLING_SERVICE_URL: string;

  /**
   * Property TASK_SERVICE_URL
   *
   * @description
   * Base URL of cadenway-task-service on the internal network.
   *
   * @type {string}
   * @readonly
   */
  readonly TASK_SERVICE_URL: string;

  /**
   * Property DOCUMENT_SERVICE_URL
   *
   * @description
   * Base URL of cadenway-document-service on the internal network.
   *
   * @type {string}
   * @readonly
   */
  readonly DOCUMENT_SERVICE_URL: string;

  /**
   * Property STORAGE_SERVICE_URL
   *
   * @description
   * Base URL of cadenway-storage-service on the internal network.
   *
   * @type {string}
   * @readonly
   */
  readonly STORAGE_SERVICE_URL: string;

  /**
   * Property NOTIFICATION_SERVICE_URL
   *
   * @description
   * Base URL of cadenway-notification-service on the internal network.
   *
   * @type {string}
   * @readonly
   */
  readonly NOTIFICATION_SERVICE_URL: string;

  /**
   * Property AUTOMATION_SERVICE_URL
   *
   * @description
   * Base URL of cadenway-automation-service on the internal network.
   *
   * @type {string}
   * @readonly
   */
  readonly AUTOMATION_SERVICE_URL: string;

  /**
   * Property INTEGRATION_SERVICE_URL
   *
   * @description
   * Base URL of cadenway-integration-service on the internal network.
   *
   * @type {string}
   * @readonly
   */
  readonly INTEGRATION_SERVICE_URL: string;

  /**
   * Property SEARCH_SERVICE_URL
   *
   * @description
   * Base URL of cadenway-search-service on the internal network.
   *
   * @type {string}
   * @readonly
   */
  readonly SEARCH_SERVICE_URL: string;
  // #endregion
}

/**
 * Function isExactOrigin
 *
 * @description
 * Tells whether a text is a serialized origin as a browser sends it in the `Origin` header: an
 * HTTP or HTTPS URL reduced to its scheme, host and port. The comparison with the parsed origin
 * refuses a path, a trailing slash, credentials, uppercase letters and a default port written out,
 * so that an allowed origin can only be compared by exact string equality.
 *
 * @param {string} text - One entry of `ALLOWED_ORIGINS`.
 * @returns {boolean} `true` when the text is an exact HTTP or HTTPS origin.
 */
function isExactOrigin(text: string): boolean {
  if (!URL.canParse(text)) {
    return false;
  }
  const url: URL = new URL(text);
  return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === text;
}

/**
 * Constant serviceUrlSchema
 *
 * @description
 * Schema of a `<NAME>_SERVICE_URL` variable: an HTTP or HTTPS URL. The internal clients take their
 * base URL from it, never from code.
 *
 * @type {z.ZodType<string>}
 */
const serviceUrlSchema: z.ZodType<string> = z.url({
  protocol: /^https?$/u,
  error: 'Expected an http or https URL.',
});

/**
 * Constant allowedOriginsSchema
 *
 * @description
 * Schema of `ALLOWED_ORIGINS`: a comma-separated list of at least one exact origin. The messages
 * describe the expectation and never repeat the received text.
 *
 * @type {z.ZodType<readonly string[]>}
 */
const allowedOriginsSchema: z.ZodType<readonly string[]> = z
  .string()
  .transform((text: string): string[] => text.split(',').map((entry: string) => entry.trim()))
  .pipe(
    z
      .array(
        z
          .string()
          .refine(
            isExactOrigin,
            'Expected an exact origin such as https://app.example.com: http or https, no path, no trailing slash, lowercase, no wildcard.',
          ),
      )
      .min(1),
  );

/** The continuations of the flows that return through the provider callbacks of the sign-in. */
type ReturningContinuation =
  | 'FEDERATED_LINK_CONTINUATION_URL'
  | 'FEDERATED_REAUTHENTICATION_CONTINUATION_URL'
  | 'FEDERATED_DESKTOP_APPROVAL_CONTINUATION_URL';

/**
 * The fixed Webapp path of each federated continuation variable: the sign-in continuation, the
 * continuation of a flow that links a sign-in provider, the one of a re-authentication at the
 * company SSO and the one of a company SSO approval of a desktop sign-in.
 */
const CONTINUATION_PATHS: readonly (readonly [
  'FEDERATED_CONTINUATION_URL' | ReturningContinuation,
  string,
])[] = [
  ['FEDERATED_CONTINUATION_URL', '/auth/federated/continue'],
  ['FEDERATED_LINK_CONTINUATION_URL', '/account/security/sign-in-providers/continue'],
  ['FEDERATED_REAUTHENTICATION_CONTINUATION_URL', '/auth/reauthentication/continue'],
  ['FEDERATED_DESKTOP_APPROVAL_CONTINUATION_URL', '/auth/desktop/approve/continue'],
];

/** The continuations that need the sign-in continuation on their origin. */
const RETURNING_CONTINUATIONS: readonly ReturningContinuation[] = [
  'FEDERATED_LINK_CONTINUATION_URL',
  'FEDERATED_REAUTHENTICATION_CONTINUATION_URL',
  'FEDERATED_DESKTOP_APPROVAL_CONTINUATION_URL',
];

/**
 * Tells whether a continuation URL is exactly `<origin><path>` on an allowed origin, over HTTPS
 * or on an HTTP loopback host, with no query, fragment or other spelling.
 */
function isContinuationUrl(value: string, path: string, origins: readonly string[]): boolean {
  const url = URL.parse(value);
  if (url === null) return false;
  const loopback =
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.hostname.endsWith('.localhost');
  return (
    origins.includes(url.origin) &&
    (url.protocol === 'https:' || loopback) &&
    url.href === `${url.origin}${path}` &&
    value === url.href
  );
}

/**
 * Constant appConfigSchema
 *
 * @description
 * Zod schema of the environment of the gateway, for `loadConfig` and `ConfigModule.forRoot`.
 * `INTERNAL_TOKEN_ISSUER` and `INTERNAL_TOKEN_PRIVATE_JWK` keep the rules of
 * `@cadenway/nest-common`: a lowercase kebab-case name and one line of JSON holding an Ed25519
 * private JSON Web Key with its `kid`. `REDIS_URL` keeps the rule of `redisConfigShape`: a
 * `redis://` or `rediss://` URL. No variable of this schema has a default except those of
 * `baseConfigShape`, `API_USAGE_METERING_ENABLED` and `API_CALLS_QUOTA_ENFORCED` (`false`). The NATS variables keep the rules
 * of `messagingConfigShape`; an empty value, as Compose passes an unset one, counts as unset.
 *
 * @type {z.ZodType<AppConfig>}
 */
export const appConfigSchema: z.ZodType<AppConfig> = z
  .object({
    ...baseConfigShape,
    ...internalTokenSignerConfigShape,
    ...redisConfigShape,
    API_USAGE_METERING_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    API_CALLS_QUOTA_ENFORCED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    NATS_URL: z.preprocess(
      (value: unknown) => (value === '' ? undefined : value),
      messagingConfigShape.NATS_URL.optional(),
    ),
    NATS_USER: z.preprocess(
      (value: unknown) => (value === '' ? undefined : value),
      messagingConfigShape.NATS_USER,
    ),
    NATS_PASSWORD: z.preprocess(
      (value: unknown) => (value === '' ? undefined : value),
      messagingConfigShape.NATS_PASSWORD,
    ),
    ALLOWED_ORIGINS: allowedOriginsSchema,
    FEDERATED_CONTINUATION_URL: z.preprocess(
      (value: unknown) => (value === '' ? undefined : value),
      z.url({ protocol: /^https?$/u }).optional(),
    ),
    FEDERATED_LINK_CONTINUATION_URL: z.preprocess(
      (value: unknown) => (value === '' ? undefined : value),
      z.url({ protocol: /^https?$/u }).optional(),
    ),
    FEDERATED_REAUTHENTICATION_CONTINUATION_URL: z.preprocess(
      (value: unknown) => (value === '' ? undefined : value),
      z.url({ protocol: /^https?$/u }).optional(),
    ),
    FEDERATED_DESKTOP_APPROVAL_CONTINUATION_URL: z.preprocess(
      (value: unknown) => (value === '' ? undefined : value),
      z.url({ protocol: /^https?$/u }).optional(),
    ),
    IDENTITY_SERVICE_URL: serviceUrlSchema,
    ORGANIZATION_SERVICE_URL: serviceUrlSchema,
    BILLING_SERVICE_URL: serviceUrlSchema,
    TASK_SERVICE_URL: serviceUrlSchema,
    DOCUMENT_SERVICE_URL: serviceUrlSchema,
    STORAGE_SERVICE_URL: serviceUrlSchema,
    NOTIFICATION_SERVICE_URL: serviceUrlSchema,
    AUTOMATION_SERVICE_URL: serviceUrlSchema,
    INTEGRATION_SERVICE_URL: serviceUrlSchema,
    SEARCH_SERVICE_URL: serviceUrlSchema,
  })
  .superRefine((config, context) => {
    if (config.API_USAGE_METERING_ENABLED && config.NATS_URL === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['NATS_URL'],
        message: 'Required while API_USAGE_METERING_ENABLED is true.',
      });
    }
  })
  .superRefine((config, context) => {
    // Billing counts only the calls the gateway meters: without metering, the allowance is never
    // reached and the enforcement would silently do nothing.
    if (config.API_CALLS_QUOTA_ENFORCED && !config.API_USAGE_METERING_ENABLED) {
      context.addIssue({
        code: 'custom',
        path: ['API_CALLS_QUOTA_ENFORCED'],
        message:
          'API_CALLS_QUOTA_ENFORCED=true requires API_USAGE_METERING_ENABLED=true: without metering the allowance is never reached.',
      });
    }
  })
  .superRefine((config, context) => {
    for (const [variable, path] of CONTINUATION_PATHS) {
      const value = config[variable];
      if (value !== undefined && !isContinuationUrl(value, path, config.ALLOWED_ORIGINS)) {
        context.addIssue({
          code: 'custom',
          path: [variable],
          message: 'Expected the fixed federation continuation path on an allowed Webapp origin.',
        });
      }
    }
  })
  .superRefine((config, context) => {
    // A link, re-authentication or desktop approval flow returns through the provider callback of
    // the sign-in, which needs the sign-in continuation; the continuations belong to one Webapp
    // origin. The sign-in continuation alone stays valid: the start of such a flow then answers
    // 503, so no such flow exists.
    const signIn = config.FEDERATED_CONTINUATION_URL;
    for (const variable of RETURNING_CONTINUATIONS) {
      const continuation = config[variable];
      if (continuation === undefined) continue;
      if (signIn === undefined || URL.parse(signIn)?.origin !== URL.parse(continuation)?.origin) {
        context.addIssue({
          code: 'custom',
          path: [variable],
          message: 'Requires FEDERATED_CONTINUATION_URL on the same origin.',
        });
      }
    }
  });
