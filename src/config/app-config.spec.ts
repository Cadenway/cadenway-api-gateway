import { generateKeyPairSync, randomBytes } from 'node:crypto';

import { ConfigError, loadConfig } from '@cadenway/nest-common';
import { describe, expect, it } from 'vitest';

import { appConfigSchema } from './app-config.js';
import type { AppConfig } from './app-config.js';

/**
 * Function privateJwk
 *
 * @description
 * Generates an Ed25519 private JSON Web Key for one test, as one line of JSON: no key is ever
 * committed, not even a test one.
 *
 * @returns {string} The `INTERNAL_TOKEN_PRIVATE_JWK` value.
 */
function privateJwk(): string {
  const jwk: JsonWebKey = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' });
  return JSON.stringify({
    kty: 'OKP',
    crv: 'Ed25519',
    x: jwk.x,
    d: jwk.d,
    kid: randomBytes(8).toString('hex'),
  });
}

/**
 * Function validEnvironment
 *
 * @description
 * Builds an environment the schema accepts, with every variable the gateway requires.
 *
 * @param {Record<string, string>} overrides - Variables to replace or add.
 * @returns {Record<string, string>} The environment map.
 */
function validEnvironment(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    PORT: '3000',
    REDIS_URL: 'redis://localhost:6379',
    ALLOWED_ORIGINS: 'https://app.cadenway.test, https://cadenway.test',
    INTERNAL_TOKEN_ISSUER: 'api-gateway',
    INTERNAL_TOKEN_PRIVATE_JWK: privateJwk(),
    IDENTITY_SERVICE_URL: 'http://localhost:3010',
    ORGANIZATION_SERVICE_URL: 'http://localhost:3011',
    BILLING_SERVICE_URL: 'http://localhost:3012',
    TASK_SERVICE_URL: 'http://localhost:3013',
    DOCUMENT_SERVICE_URL: 'http://localhost:3014',
    STORAGE_SERVICE_URL: 'http://localhost:3015',
    NOTIFICATION_SERVICE_URL: 'http://localhost:3016',
    AUTOMATION_SERVICE_URL: 'http://localhost:3017',
    INTEGRATION_SERVICE_URL: 'http://localhost:3018',
    SEARCH_SERVICE_URL: 'http://localhost:3019',
    ...overrides,
  };
}

/**
 * Function configIssues
 *
 * @description
 * Loads an environment that must be refused and returns the issues of the `ConfigError`.
 *
 * @param {Record<string, string>} env - Environment to validate.
 * @returns {readonly string[]} One `<NAME>: <reason>` entry per invalid variable.
 * @throws {Error} When the environment is accepted.
 */
function configIssues(env: Record<string, string>): readonly string[] {
  try {
    loadConfig(appConfigSchema, env);
  } catch (error: unknown) {
    if (error instanceof ConfigError) {
      return error.issues;
    }
    throw error;
  }
  throw new Error('The environment was accepted.');
}

describe('appConfigSchema', () => {
  it('leaves federated sign-in disabled when Compose passes an empty continuation', () => {
    const config = loadConfig(
      appConfigSchema,
      validEnvironment({ FEDERATED_CONTINUATION_URL: '' }),
    );
    expect(config.FEDERATED_CONTINUATION_URL).toBeUndefined();
  });

  it('allows the fixed sign-in and link continuations on the local Webapp origin', () => {
    const url = 'http://app.cadenway.localhost/auth/federated/continue';
    const link = 'http://app.cadenway.localhost/account/security/sign-in-providers/continue';
    const config = loadConfig(
      appConfigSchema,
      validEnvironment({
        ALLOWED_ORIGINS: 'http://app.cadenway.localhost',
        FEDERATED_CONTINUATION_URL: url,
        FEDERATED_LINK_CONTINUATION_URL: link,
      }),
    );
    expect(config.FEDERATED_CONTINUATION_URL).toBe(url);
    expect(config.FEDERATED_LINK_CONTINUATION_URL).toBe(link);
  });

  it('leaves the link continuation disabled with federated sign-in when Compose passes empty values', () => {
    const config = loadConfig(
      appConfigSchema,
      validEnvironment({ FEDERATED_CONTINUATION_URL: '', FEDERATED_LINK_CONTINUATION_URL: '' }),
    );
    expect(config.FEDERATED_LINK_CONTINUATION_URL).toBeUndefined();
  });

  it.each([
    'https://different.example.test/auth/federated/continue',
    'https://app.cadenway.test/auth/federated/continue?next=/',
    'https://app.cadenway.test/other',
  ])('refuses an unmatched or noncanonical federation continuation', (url) => {
    expect(
      configIssues(
        validEnvironment({
          FEDERATED_CONTINUATION_URL: url,
          FEDERATED_LINK_CONTINUATION_URL:
            'https://app.cadenway.test/account/security/sign-in-providers/continue',
        }),
      ),
    ).toContainEqual(expect.stringMatching(/^FEDERATED_CONTINUATION_URL: /u));
  });

  it.each([
    'https://app.cadenway.test/auth/federated/continue',
    'https://app.cadenway.test/account/security/sign-in-providers/continue/',
    'https://app.cadenway.test/en/account/security/sign-in-providers/continue',
  ])('refuses a link continuation off its fixed path: %s', (link) => {
    expect(
      configIssues(
        validEnvironment({
          FEDERATED_CONTINUATION_URL: 'https://app.cadenway.test/auth/federated/continue',
          FEDERATED_LINK_CONTINUATION_URL: link,
        }),
      ),
    ).toEqual([expect.stringMatching(/^FEDERATED_LINK_CONTINUATION_URL: /u)]);
  });

  it('keeps federated sign-in without the link continuation, which stays unset', () => {
    const config = loadConfig(
      appConfigSchema,
      validEnvironment({
        FEDERATED_CONTINUATION_URL: 'https://app.cadenway.test/auth/federated/continue',
      }),
    );
    expect(config.FEDERATED_CONTINUATION_URL).toBe(
      'https://app.cadenway.test/auth/federated/continue',
    );
    expect(config.FEDERATED_LINK_CONTINUATION_URL).toBeUndefined();
  });

  it.each<Record<string, string>>([
    {
      FEDERATED_LINK_CONTINUATION_URL:
        'https://app.cadenway.test/account/security/sign-in-providers/continue',
    },
    {
      FEDERATED_CONTINUATION_URL: 'https://app.cadenway.test/auth/federated/continue',
      FEDERATED_LINK_CONTINUATION_URL:
        'https://cadenway.test/account/security/sign-in-providers/continue',
    },
  ])('requires the sign-in continuation on the same origin for the link one', (variables) => {
    expect(configIssues(validEnvironment(variables))).toEqual([
      expect.stringMatching(/^FEDERATED_LINK_CONTINUATION_URL: /u),
    ]);
  });

  it('allows the fixed re-authentication continuation beside the sign-in one', () => {
    const reauthentication = 'http://app.cadenway.localhost/auth/reauthentication/continue';
    const config = loadConfig(
      appConfigSchema,
      validEnvironment({
        ALLOWED_ORIGINS: 'http://app.cadenway.localhost',
        FEDERATED_CONTINUATION_URL: 'http://app.cadenway.localhost/auth/federated/continue',
        FEDERATED_REAUTHENTICATION_CONTINUATION_URL: reauthentication,
      }),
    );
    expect(config.FEDERATED_REAUTHENTICATION_CONTINUATION_URL).toBe(reauthentication);
    expect(config.FEDERATED_LINK_CONTINUATION_URL).toBeUndefined();
  });

  it('leaves the re-authentication continuation disabled when Compose passes an empty value', () => {
    const config = loadConfig(
      appConfigSchema,
      validEnvironment({ FEDERATED_REAUTHENTICATION_CONTINUATION_URL: '' }),
    );
    expect(config.FEDERATED_REAUTHENTICATION_CONTINUATION_URL).toBeUndefined();
  });

  it.each([
    'https://app.cadenway.test/auth/federated/continue',
    'https://app.cadenway.test/auth/reauthentication/continue?next=/',
    'https://app.cadenway.test/fr/auth/reauthentication/continue',
  ])('refuses a re-authentication continuation off its fixed path: %s', (reauthentication) => {
    expect(
      configIssues(
        validEnvironment({
          FEDERATED_CONTINUATION_URL: 'https://app.cadenway.test/auth/federated/continue',
          FEDERATED_REAUTHENTICATION_CONTINUATION_URL: reauthentication,
        }),
      ),
    ).toEqual([expect.stringMatching(/^FEDERATED_REAUTHENTICATION_CONTINUATION_URL: /u)]);
  });

  it.each<Record<string, string>>([
    {
      FEDERATED_REAUTHENTICATION_CONTINUATION_URL:
        'https://app.cadenway.test/auth/reauthentication/continue',
    },
    {
      FEDERATED_CONTINUATION_URL: 'https://app.cadenway.test/auth/federated/continue',
      FEDERATED_REAUTHENTICATION_CONTINUATION_URL:
        'https://cadenway.test/auth/reauthentication/continue',
    },
  ])(
    'requires the sign-in continuation on the same origin for the re-authentication one',
    (variables) => {
      expect(configIssues(validEnvironment(variables))).toEqual([
        expect.stringMatching(/^FEDERATED_REAUTHENTICATION_CONTINUATION_URL: /u),
      ]);
    },
  );

  it('allows the fixed desktop approval continuation beside the sign-in one', () => {
    const desktop = 'http://app.cadenway.localhost/auth/desktop/approve/continue';
    const config = loadConfig(
      appConfigSchema,
      validEnvironment({
        ALLOWED_ORIGINS: 'http://app.cadenway.localhost',
        FEDERATED_CONTINUATION_URL: 'http://app.cadenway.localhost/auth/federated/continue',
        FEDERATED_DESKTOP_APPROVAL_CONTINUATION_URL: desktop,
      }),
    );
    expect(config.FEDERATED_DESKTOP_APPROVAL_CONTINUATION_URL).toBe(desktop);
  });

  it('leaves the desktop approval continuation disabled when Compose passes an empty value', () => {
    const config = loadConfig(
      appConfigSchema,
      validEnvironment({ FEDERATED_DESKTOP_APPROVAL_CONTINUATION_URL: '' }),
    );
    expect(config.FEDERATED_DESKTOP_APPROVAL_CONTINUATION_URL).toBeUndefined();
  });

  it.each([
    'https://app.cadenway.test/auth/reauthentication/continue',
    'https://app.cadenway.test/auth/desktop/approve/continue?next=/',
    'https://app.cadenway.test/fr/auth/desktop/approve/continue',
  ])('refuses a desktop approval continuation off its fixed path: %s', (desktop) => {
    expect(
      configIssues(
        validEnvironment({
          FEDERATED_CONTINUATION_URL: 'https://app.cadenway.test/auth/federated/continue',
          FEDERATED_DESKTOP_APPROVAL_CONTINUATION_URL: desktop,
        }),
      ),
    ).toEqual([expect.stringMatching(/^FEDERATED_DESKTOP_APPROVAL_CONTINUATION_URL: /u)]);
  });

  it.each<Record<string, string>>([
    {
      FEDERATED_DESKTOP_APPROVAL_CONTINUATION_URL:
        'https://app.cadenway.test/auth/desktop/approve/continue',
    },
    {
      FEDERATED_CONTINUATION_URL: 'https://app.cadenway.test/auth/federated/continue',
      FEDERATED_DESKTOP_APPROVAL_CONTINUATION_URL:
        'https://cadenway.test/auth/desktop/approve/continue',
    },
  ])(
    'requires the sign-in continuation on the same origin for the desktop approval one',
    (variables) => {
      expect(configIssues(validEnvironment(variables))).toEqual([
        expect.stringMatching(/^FEDERATED_DESKTOP_APPROVAL_CONTINUATION_URL: /u),
      ]);
    },
  );

  it('reads a complete environment with the defaults of the kit', () => {
    const config: Readonly<AppConfig> = loadConfig(appConfigSchema, validEnvironment());

    expect(config).toMatchObject({
      NODE_ENV: 'production',
      PORT: 3000,
      LOG_LEVEL: 'info',
      LOG_PRETTY: false,
      REDIS_URL: 'redis://localhost:6379',
      INTERNAL_TOKEN_ISSUER: 'api-gateway',
      TASK_SERVICE_URL: 'http://localhost:3013',
    });
    expect(config.ALLOWED_ORIGINS).toEqual(['https://app.cadenway.test', 'https://cadenway.test']);
    expect(config.INTERNAL_TOKEN_PRIVATE_JWK).toMatchObject({ kty: 'OKP', crv: 'Ed25519' });
  });

  it('refuses to start without the signing key and names the variable', () => {
    const env: Record<string, string> = validEnvironment();
    delete env.INTERNAL_TOKEN_PRIVATE_JWK;

    expect(configIssues(env)).toEqual([expect.stringMatching(/^INTERNAL_TOKEN_PRIVATE_JWK: /u)]);
    expect(configIssues(validEnvironment({ INTERNAL_TOKEN_PRIVATE_JWK: '' }))).toEqual([
      expect.stringMatching(/^INTERNAL_TOKEN_PRIVATE_JWK: /u),
    ]);
  });

  it('never prints the value of a refused signing key', () => {
    const publicOnly: string = JSON.stringify({
      kty: 'OKP',
      crv: 'Ed25519',
      x: 'A'.repeat(43),
      kid: 'secret-kid-value',
    });

    const issues: readonly string[] = configIssues(
      validEnvironment({ INTERNAL_TOKEN_PRIVATE_JWK: publicOnly }),
    );

    expect(issues.length).toBeGreaterThan(0);
    expect(issues.every((issue: string) => issue.startsWith('INTERNAL_TOKEN_PRIVATE_JWK'))).toBe(
      true,
    );
    expect(issues.join('\n')).not.toContain('secret-kid-value');
  });

  it('requires every variable the gateway reads', () => {
    expect(configIssues({}).map((issue: string) => issue.split(':')[0])).toEqual([
      'PORT',
      'INTERNAL_TOKEN_ISSUER',
      'INTERNAL_TOKEN_PRIVATE_JWK',
      'REDIS_URL',
      'ALLOWED_ORIGINS',
      'IDENTITY_SERVICE_URL',
      'ORGANIZATION_SERVICE_URL',
      'BILLING_SERVICE_URL',
      'TASK_SERVICE_URL',
      'DOCUMENT_SERVICE_URL',
      'STORAGE_SERVICE_URL',
      'NOTIFICATION_SERVICE_URL',
      'AUTOMATION_SERVICE_URL',
      'INTEGRATION_SERVICE_URL',
      'SEARCH_SERVICE_URL',
    ]);
  });

  it.each([
    ['a wildcard', '*'],
    ['a trailing slash', 'https://app.cadenway.test/'],
    ['a path', 'https://app.cadenway.test/login'],
    ['uppercase letters', 'https://App.cadenway.test'],
    ['another scheme', 'ftp://app.cadenway.test'],
    ['an empty entry', 'https://app.cadenway.test,'],
    ['the null origin', 'null'],
  ])('refuses an allowed origin with %s', (_label: string, origins: string) => {
    const issues: readonly string[] = configIssues(validEnvironment({ ALLOWED_ORIGINS: origins }));

    expect(issues).toEqual([expect.stringMatching(/^ALLOWED_ORIGINS(\.\d+)?: /u)]);
    expect(issues.join('\n')).not.toContain(origins);
  });

  it('accepts an origin with an explicit port, as on a workstation', () => {
    const config: Readonly<AppConfig> = loadConfig(
      appConfigSchema,
      validEnvironment({ ALLOWED_ORIGINS: 'http://localhost:4200' }),
    );

    expect(config.ALLOWED_ORIGINS).toEqual(['http://localhost:4200']);
  });

  it('refuses a service address that is not an http or https URL', () => {
    expect(configIssues(validEnvironment({ TASK_SERVICE_URL: 'task-service:3013' }))).toEqual([
      'TASK_SERVICE_URL: Expected an http or https URL.',
    ]);
    expect(configIssues(validEnvironment({ SEARCH_SERVICE_URL: 'ftp://localhost:3019' }))).toEqual([
      'SEARCH_SERVICE_URL: Expected an http or https URL.',
    ]);
  });

  it('leaves usage metering off and needs no NATS variable by default', () => {
    const config: Readonly<AppConfig> = loadConfig(
      appConfigSchema,
      validEnvironment({ NATS_URL: '', NATS_USER: '', NATS_PASSWORD: '' }),
    );

    expect(config.API_USAGE_METERING_ENABLED).toBe(false);
    expect(config.NATS_URL).toBeUndefined();
    expect(config.NATS_USER).toBeUndefined();
    expect(config.NATS_PASSWORD).toBeUndefined();
  });

  it('requires NATS_URL once usage metering is on, and reads the user of the gateway', () => {
    expect(configIssues(validEnvironment({ API_USAGE_METERING_ENABLED: 'true' }))).toEqual([
      'NATS_URL: required, not set',
    ]);
    const config: Readonly<AppConfig> = loadConfig(
      appConfigSchema,
      validEnvironment({
        API_USAGE_METERING_ENABLED: 'true',
        NATS_URL: 'nats://localhost:4222',
        NATS_USER: 'api-gateway',
        NATS_PASSWORD: 'local-password',
      }),
    );
    expect(config).toMatchObject({
      API_USAGE_METERING_ENABLED: true,
      NATS_URL: 'nats://localhost:4222',
      NATS_USER: 'api-gateway',
    });
  });

  it.each(['yes', '1', 'TRUE'])('refuses the metering switch %s', (value: string) => {
    expect(configIssues(validEnvironment({ API_USAGE_METERING_ENABLED: value }))).toEqual([
      expect.stringMatching(/^API_USAGE_METERING_ENABLED: /u),
    ]);
  });

  it('leaves the API call allowance unenforced by default and reads its switch', () => {
    expect(loadConfig(appConfigSchema, validEnvironment({})).API_CALLS_QUOTA_ENFORCED).toBe(false);
    expect(
      loadConfig(
        appConfigSchema,
        validEnvironment({
          API_CALLS_QUOTA_ENFORCED: 'true',
          API_USAGE_METERING_ENABLED: 'true',
          NATS_URL: 'nats://localhost:4222',
        }),
      ).API_CALLS_QUOTA_ENFORCED,
    ).toBe(true);
    expect(configIssues(validEnvironment({ API_CALLS_QUOTA_ENFORCED: 'yes' }))).toEqual([
      expect.stringMatching(/^API_CALLS_QUOTA_ENFORCED: /u),
    ]);
  });

  it('refuses an enforced API call allowance without usage metering, naming both variables', () => {
    const meteringOff: readonly Record<string, string>[] = [
      {},
      { API_USAGE_METERING_ENABLED: 'false' },
    ];
    for (const metering of meteringOff) {
      expect(
        configIssues(validEnvironment({ API_CALLS_QUOTA_ENFORCED: 'true', ...metering })),
      ).toEqual([
        'API_CALLS_QUOTA_ENFORCED: API_CALLS_QUOTA_ENFORCED=true requires API_USAGE_METERING_ENABLED=true: without metering the allowance is never reached.',
      ]);
    }
  });

  it('refuses a NATS address that is not a nats or tls URL', () => {
    expect(configIssues(validEnvironment({ NATS_URL: 'http://localhost:4222' }))).toEqual([
      expect.stringMatching(/^NATS_URL: /u),
    ]);
  });

  it('refuses a Redis address that is not a redis URL', () => {
    expect(configIssues(validEnvironment({ REDIS_URL: 'http://localhost:6379' }))).toEqual([
      'REDIS_URL: Expected a redis:// or rediss:// URL.',
    ]);
  });
});
