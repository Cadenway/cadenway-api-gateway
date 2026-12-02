# cadenway-api-gateway documentation

Planned role: cadenway-api-gateway is the only API the applications and third-party integrations see (`api.<domain>` behind Traefik). It verifies session tokens and personal API tokens, sets the current organization, limits throughput, routes to the internal services and aggregates their responses (task detail, home, command palette). Local port 3000.

## Current status

The gateway runs on the shared runtime of `@cadenway/nest-common`: validated configuration, JSON
logs, OpenTelemetry, `application/problem+json` errors, the request deadline, the internal token
signer, the public-edge HTTP settings (security headers, cookies, one trusted proxy hop, CORS for
the allowed origins) and the health routes, whose readiness checks Redis. It serves every route
of `openapi/public/auth.yaml`, `organizations.yaml`, `members.yaml`, `api-tokens.yaml`,
`spaces.yaml`, `lists.yaml`, `tasks.yaml`, `access.yaml`, `archives.yaml` and `trash.yaml` through
the clients of identity-service, organization-service and task-service generated from their
internal contracts (phases P2a, P2b, P3a and P3b-1 of the integration plan). It authenticates the session cookie and the
personal API token by introspecting them on every request, enforces the security requirement and
the organization scope of each operation, and limits each session or token to 600 requests per
minute on Redis, each client address to 60 requests without a credential and 10 failed bearer
tokens per minute. Behind `API_USAGE_METERING_ENABLED` it meters the personal API token calls and
publishes them to NATS as `api-usage.recorded.v1` (phase P5); behind `API_CALLS_QUOTA_ENFORCED` it
refuses them with `429 quota.api-calls-exceeded` once Billing reports the monthly allowance of
their organization used up, which requires the metering. The target
architecture in this guide is what the rest must follow.

## Read the guides

- [Architecture and ownership](architecture.md): boundaries and planned repository structure.
- [Development and checks](development.md): prerequisites, planned commands and verification.
- [Domain and integration](integration.md): repository-specific contracts, behavior and dependencies.

## Sources and policy

- [Repository overview](../.github/README.md) and [contribution guide](../.github/CONTRIBUTING.md).
- [Repository instructions and hard limits](../AGENTS.md).
- [Claude Code instructions](../CLAUDE.md) and [tooling](../.claude/README.md).
- [Codex tooling](../.codex/README.md).
- [Interactive mockup](https://claude.ai/artifact/KYRM7AnsYLiBLBLKy8i4HE), [integration guide](https://claude.ai/artifact/CpJHVCiFfF9j3KbHQ2S1Et), and [repositories and packages](https://claude.ai/artifact/BPinmYxoF3mbK8w9BMB43N).

Repository instructions take precedence over this summary. Refer to the actual package manifests, implementation, specifications, and workflows once they exist; do not infer a deployed feature from a target design.
