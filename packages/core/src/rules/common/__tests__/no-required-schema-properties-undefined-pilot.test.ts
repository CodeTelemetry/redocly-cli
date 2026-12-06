// Test-only overlay for the Code Telemetry Grader pilot on PR #3487 (issue #3486).
// The same file runs unchanged on the baseline and on the candidate.
import { outdent } from 'outdent';

import { parseYamlToDocument } from '../../../../__tests__/utils.js';
import { createConfig } from '../../../config/index.js';
import { lintDocument } from '../../../lint.js';
import { BaseResolver } from '../../../resolve.js';

const lint = async (source: string) => {
  const results = await lintDocument({
    externalRefResolver: new BaseResolver(),
    document: parseYamlToDocument(source, 'foobar.yaml'),
    config: await createConfig({ rules: { 'no-required-schema-properties-undefined': 'error' } }),
  });
  return results.map((problem) => ({
    pointer: problem.location[0].pointer,
    from: problem.from?.pointer,
    message: problem.message,
  }));
};

const issueDocument = (composition: 'oneOf' | 'anyOf', branches: string[]) => outdent`
  openapi: 3.2.0
  info:
    title: Redocly Cafe
    version: 1.0.0
  paths: {}
  components:
    schemas:
      MenuItem:
        ${composition}:
${branches.map((name) => `          - $ref: '#/components/schemas/${name}'`).join('\n')}
      Beverage:
        allOf:
          - $ref: '#/components/schemas/BeverageBase'
          - required:
              - volume
      BeverageBase:
        type: object
        properties:
          volume:
            type: number
      Dessert:
        type: object
        properties:
          calories:
            type: number
`;

const sharedRequiredDocument = (composition: 'oneOf' | 'anyOf', branches: string[]) => outdent`
  openapi: 3.2.0
  info:
    title: Redocly Cafe
    version: 1.0.0
  paths: {}
  components:
    schemas:
      MenuItem:
        ${composition}:
${branches.map((name) => `          - $ref: '#/components/schemas/${name}'`).join('\n')}
      Beverage:
        allOf:
          - $ref: '#/components/schemas/BeverageBase'
          - $ref: '#/components/schemas/NeedsVolume'
      Snack:
        allOf:
          - $ref: '#/components/schemas/Dessert'
          - $ref: '#/components/schemas/NeedsVolume'
      BeverageBase:
        type: object
        properties:
          volume:
            type: number
      Dessert:
        type: object
        properties:
          calories:
            type: number
      NeedsVolume:
        required:
          - volume
`;

describe('pilot 3487: required-only allOf member reached through oneOf/anyOf', () => {
  it('control: reports an ordinary required property that no schema defines', async () => {
    expect(
      await lint(outdent`
        openapi: 3.2.0
        info:
          title: Redocly Cafe
          version: 1.0.0
        paths: {}
        components:
          schemas:
            Dessert:
              type: object
              required:
                - volume
              properties:
                calories:
                  type: number
      `)
    ).toEqual([
      {
        pointer: '#/components/schemas/Dessert/required/0',
        from: undefined,
        message: "Required property 'volume' is not defined.",
      },
    ]);
  });

  it('issue 3486 reproducer through oneOf: no problem', async () => {
    expect(await lint(issueDocument('oneOf', ['Beverage', 'Dessert']))).toEqual([]);
  });

  it('issue 3486 reproducer through oneOf, branches swapped: no problem', async () => {
    expect(await lint(issueDocument('oneOf', ['Dessert', 'Beverage']))).toEqual([]);
  });

  it('issue 3486 reproducer through anyOf: no problem', async () => {
    expect(await lint(issueDocument('anyOf', ['Beverage', 'Dessert']))).toEqual([]);
  });

  it('issue 3486 reproducer through anyOf, branches swapped: no problem', async () => {
    expect(await lint(issueDocument('anyOf', ['Dessert', 'Beverage']))).toEqual([]);
  });

  it('issue 3486 reproducer reached from a response schema first: no problem', async () => {
    const source = issueDocument('oneOf', ['Beverage', 'Dessert']).replace(
      'paths: {}',
      outdent`
        paths:
          /menu:
            get:
              responses:
                '200':
                  description: OK
                  content:
                    application/json:
                      schema:
                        oneOf:
                          - $ref: '#/components/schemas/Beverage'
                          - $ref: '#/components/schemas/Dessert'
      `
    );
    expect(await lint(source)).toEqual([]);
  });

  it('control: an inline required-only allOf member still reports when its siblings lack the property', async () => {
    // BeverageBase is the only schema with a `volume:` key
    const source = issueDocument('anyOf', ['Beverage', 'Dessert']).replace('volume:\n', 'size:\n');
    expect(await lint(source)).toEqual([
      {
        pointer: '#/components/schemas/Beverage/allOf/1/required/0',
        from: undefined,
        message: "Required property 'volume' is not defined.",
      },
    ]);
  });

  for (const composition of ['oneOf', 'anyOf'] as const) {
    for (const branches of [
      ['Beverage', 'Snack'],
      ['Snack', 'Beverage'],
    ]) {
      it(`shared required-only schema, ${composition} [${branches.join(', ')}]: reported once, for the branch lacking it`, async () => {
        const problems = await lint(sharedRequiredDocument(composition, branches));
        expect(problems.map(({ pointer, message }) => ({ pointer, message }))).toEqual([
          {
            pointer: '#/components/schemas/NeedsVolume/required/0',
            message: "Required property 'volume' is not defined.",
          },
        ]);
      });

      it(`shared required-only schema, ${composition} [${branches.join(', ')}]: attributed to the Snack usage`, async () => {
        const problems = await lint(sharedRequiredDocument(composition, branches));
        expect(problems.map(({ from }) => from)).toEqual(['#/components/schemas/Snack/allOf/1']);
      });
    }
  }
});
