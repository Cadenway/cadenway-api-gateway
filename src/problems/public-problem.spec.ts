import { ProblemException, type Problem } from '@cadenway/nest-common';
import { describe, expect, it } from 'vitest';

import { problemExamples } from '../../tests/support/public-contract.js';
import {
  DETAILED_PROBLEM_TITLES,
  PROBLEM_TITLES,
  isProblemStatus,
  publicProblem,
  siteFormProblem,
  withOperationTitle,
} from './public-problem.js';

/**
 * Constant OPERATION_TITLED_EXAMPLES
 *
 * @description
 * Problem examples whose title belongs to one operation rather than to their code, by pointer,
 * with that operation (`OPERATION_PROBLEM_TITLES`).
 *
 * @type {ReadonlyMap<string, string>}
 */
const OPERATION_TITLED_EXAMPLES: ReadonlyMap<string, string> = new Map<string, string>([
  [
    'organizations.yaml#/components/responses/OwnershipTransferOrOrganizationNotFound/content/application~1problem+json/examples/ownershipTransferNotFound/value',
    'getOwnershipTransfer',
  ],
  [
    'billing.yaml#/components/responses/SubscriptionPreconditionFailed/content/application~1problem+json/examples/versionMismatch/value',
    'updateBillingSeats',
  ],
  [
    'imports.yaml#/components/responses/SpaceWriteForbidden/content/application~1problem+json/example',
    'createImport',
  ],
]);

/**
 * Function reasonPhrase
 *
 * @description
 * The English reason phrase `ProblemException` gives a status when no title is set.
 *
 * @param {number} status - HTTP status of a problem.
 * @returns {string} The phrase.
 */
function reasonPhrase(status: number): string {
  return new ProblemException({ status: status as 400, code: 'test.phrase' }).problem.title;
}

describe('PROBLEM_TITLES', () => {
  const examples: readonly { pointer: string; value: Readonly<Record<string, unknown>> }[] =
    problemExamples();

  it('reads problem examples from every shipped public contract', () => {
    expect(examples.length).toBeGreaterThan(40);
    for (const spec of ['auth.yaml', 'organizations.yaml', 'members.yaml', 'api-tokens.yaml']) {
      expect(examples.some((example) => example.pointer.startsWith(`${spec}#`))).toBe(true);
    }
  });

  it.each(examples.map((example) => [example.pointer, example.value] as const))(
    'gives %s the title of the contract',
    (pointer, example) => {
      const details = example.details as Readonly<Record<string, unknown>> | undefined;
      const standard = publicProblem({
        status: example.status as 400,
        code: String(example.code),
        ...(details === undefined ? {} : { details }),
      });
      const operationId = OPERATION_TITLED_EXAMPLES.get(pointer);
      const error = pointer.startsWith('site.yaml#')
        ? siteFormProblem(standard)
        : operationId === undefined
          ? standard
          : withOperationTitle(operationId, standard);
      if (!(error instanceof ProblemException)) throw new Error('The example is not a problem.');
      const problem: Problem = error.problem;

      expect(problem.title).toBe(example.title);
      expect(standard.problem.title).toBe(
        DETAILED_PROBLEM_TITLES.get(String(example.code))?.(details ?? {}) ??
          PROBLEM_TITLES.get(String(example.code)) ??
          reasonPhrase(Number(example.status)),
      );
    },
  );

  it('retitles a code only for the operation that declares another title', () => {
    const problem = publicProblem({ status: 404, code: 'ownership-transfer.not-found' });
    const owner = withOperationTitle('getOwnershipTransfer', problem);
    const recipient = withOperationTitle('acceptOwnershipTransfer', problem);

    expect(owner).toBeInstanceOf(ProblemException);
    expect((owner as ProblemException).problem).toMatchObject({
      status: 404,
      code: 'ownership-transfer.not-found',
      title: 'Aucun transfert de propriété en attente.',
    });
    expect(recipient).toBe(problem);
    expect(withOperationTitle('getOwnershipTransfer', new Error('other'))).toBeInstanceOf(Error);
  });

  it('holds only codes the public contract shows with a French title', () => {
    const shown: string[] = examples.map((example) => String(example.value.code));

    for (const code of PROBLEM_TITLES.keys()) {
      expect(shown).toContain(code);
    }
  });
});

describe('publicProblem', () => {
  it('replaces the title a thrower gives with the one of the code', () => {
    const problem: Problem = publicProblem({
      status: 409,
      code: 'auth.email-taken',
      title: 'Conflict',
    }).problem;

    expect(problem.title).toBe('Un compte existe déjà avec cette adresse.');
  });

  it('keeps the reason phrase of the status for a code the web application does not show', () => {
    expect(publicProblem({ status: 403, code: 'auth.csrf-rejected' }).problem.title).toBe(
      'Forbidden',
    );
  });
});

describe('isProblemStatus', () => {
  it.each([400, 401, 403, 404, 409, 412, 422, 429, 503])('accepts %i', (status) => {
    expect(isProblemStatus(status)).toBe(true);
  });

  it.each([200, 302, 418, 500, 502])('refuses %i', (status) => {
    expect(isProblemStatus(status)).toBe(false);
  });
});
