// Test-only overlay written for the Code Telemetry grader pilot that verifies
// https://github.com/Redocly/redocly-cli/pull/3108 (implementation by cpruijsen).
// The same file runs unchanged on the historical merge base d9021020 and on the PR head 8991fbab.
// Expectations encode the PR's intended semantics: `required` lexically under `not` is not checked,
// while a named schema keeps its own `required` checked even when its only reference is under `not`.
import { outdent } from 'outdent';

import { parseYamlToDocument, replaceSourceWithRef } from '../../../../__tests__/utils.js';
import { createConfig } from '../../../config/index.js';
import { lintDocument } from '../../../lint.js';
import { BaseResolver } from '../../../resolve.js';

async function lintSource(source: string) {
  const document = parseYamlToDocument(source, 'foobar.yaml');
  const results = await lintDocument({
    externalRefResolver: new BaseResolver(),
    document,
    config: await createConfig({ rules: { 'no-required-schema-properties-undefined': 'error' } }),
  });
  return replaceSourceWithRef(results).map((problem) => ({
    pointer: problem.location[0].pointer,
    message: problem.message,
  }));
}

describe('pilot 3108: no-required-schema-properties-undefined and not', () => {
  it('issue 3104: not.required naming an undeclared property is not reported', async () => {
    const problems = await lintSource(outdent`
      openapi: 3.1.0
      components:
        schemas:
          Contact:
            type: object
            properties:
              email:
                type: string
            not:
              required:
                - phone
    `);
    expect(problems).toMatchInlineSnapshot(`[]`);
  });

  it('not.required naming a declared property is not reported (OAS 3.0)', async () => {
    const problems = await lintSource(outdent`
      openapi: 3.0.3
      components:
        schemas:
          Contact:
            type: object
            properties:
              email:
                type: string
              phone:
                type: string
            not:
              required:
                - email
                - phone
    `);
    expect(problems).toMatchInlineSnapshot(`[]`);
  });

  it('not.required next to a $ref is not reported', async () => {
    const problems = await lintSource(outdent`
      openapi: 3.1.0
      components:
        schemas:
          Contact:
            type: object
            properties:
              email:
                type: string
          Restricted:
            not:
              $ref: '#/components/schemas/Contact'
              required:
                - missing
    `);
    expect(problems).toMatchInlineSnapshot(`[]`);
  });

  it('required inside a composition under not is not reported', async () => {
    const problems = await lintSource(outdent`
      openapi: 3.1.0
      components:
        schemas:
          Contact:
            type: object
            properties:
              email:
                type: string
          Restricted:
            not:
              anyOf:
                - required:
                    - missing
                - $ref: '#/components/schemas/Contact'
                  required:
                    - alsoMissing
    `);
    expect(problems).toMatchInlineSnapshot(`[]`);
  });

  it('required in a property schema nested under not is not reported', async () => {
    const problems = await lintSource(outdent`
      openapi: 3.1.0
      components:
        schemas:
          Restricted:
            type: object
            not:
              properties:
                address:
                  type: object
                  required:
                    - street
    `);
    expect(problems).toMatchInlineSnapshot(`[]`);
  });

  it('control: an ordinary invalid named schema is reported', async () => {
    const problems = await lintSource(outdent`
      openapi: 3.1.0
      components:
        schemas:
          Pet:
            type: object
            properties:
              name:
                type: string
            required:
              - name
              - missing
    `);
    expect(problems).toMatchInlineSnapshot(`
      [
        {
          "message": "Required property 'missing' is not defined.",
          "pointer": "#/components/schemas/Pet/required/1",
        },
      ]
    `);
  });

  it('a top-level required next to not is still reported, the not branch is not', async () => {
    const problems = await lintSource(outdent`
      openapi: 3.1.0
      components:
        schemas:
          Contact:
            type: object
            properties:
              email:
                type: string
            required:
              - missingTop
            not:
              required:
                - missingInNot
    `);
    expect(problems).toMatchInlineSnapshot(`
      [
        {
          "message": "Required property 'missingTop' is not defined.",
          "pointer": "#/components/schemas/Contact/required/0",
        },
      ]
    `);
  });

  it('an invalid named schema referenced only under not is reported when the not is walked first', async () => {
    const problems = await lintSource(outdent`
      openapi: 3.1.0
      paths:
        /a:
          get:
            responses:
              '200':
                description: ok
                content:
                  application/json:
                    schema:
                      $ref: '#/components/schemas/Excluded'
      components:
        schemas:
          Excluded:
            not:
              $ref: '#/components/schemas/Bad'
          Bad:
            type: object
            properties:
              email:
                type: string
            required:
              - missing
    `);
    expect(problems).toMatchInlineSnapshot(`
      [
        {
          "message": "Required property 'missing' is not defined.",
          "pointer": "#/components/schemas/Bad/required/0",
        },
      ]
    `);
  });

  it('an invalid named schema referenced only under not is reported with no paths', async () => {
    const problems = await lintSource(outdent`
      openapi: 3.1.0
      components:
        schemas:
          Bad:
            type: object
            properties:
              email:
                type: string
            required:
              - missing
          Excluded:
            not:
              $ref: '#/components/schemas/Bad'
    `);
    expect(problems).toMatchInlineSnapshot(`
      [
        {
          "message": "Required property 'missing' is not defined.",
          "pointer": "#/components/schemas/Bad/required/0",
        },
      ]
    `);
  });
});
