// Test-only overlay for an independent verification of PR #3305 (issue #1233).
// It uses only APIs that exist on both the baseline and the PR head, so the same
// assertions run unchanged on both revisions.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { outdent } from 'outdent';

import { parseYamlToDocument } from '../../__tests__/utils.js';
import { bundleDocument } from '../bundle/bundle-document.js';
import { createConfig } from '../config/index.js';
import { Oas3_1Types } from '../index.js';
import { lintDocument } from '../lint.js';
import { BaseResolver } from '../resolve.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const makeDocument = () =>
  parseYamlToDocument(
    outdent`
      openapi: 3.1.0
      info:
        title: Schema id scope
        version: 1.0.0
      paths:
        /pets:
          get:
            responses:
              '200':
                description: OK
                content:
                  application/json:
                    schema:
                      $ref: '#/components/schemas/Pet'
        /owners:
          get:
            responses:
              '200':
                description: OK
                content:
                  application/json:
                    schema:
                      $ref: '#/components/schemas/Owner'
      components:
        schemas:
          Pet:
            $id: 'https://example.com/schemas/pet.json'
            type: object
            properties:
              collar:
                $ref: '#/$defs/Collar'
              harness:
                $id: 'parts/harness.json'
                type: object
                properties:
                  tag:
                    $ref: '../tag.json'
                  buckle:
                    $ref: '#/$defs/Buckle'
                $defs:
                  Buckle:
                    type: string
                    const: harness-buckle
              widget:
                $ref: 'urn:example:widget'
            $defs:
              Collar:
                type: object
                properties:
                  size:
                    type: integer
              Buckle:
                type: string
                const: pet-buckle
          Tag:
            $id: 'https://example.com/schemas/tag.json'
            type: object
            properties:
              code:
                type: string
          Widget:
            $id: 'urn:example:widget'
            type: object
            properties:
              id:
                type: string
          Owner:
            type: object
            properties:
              plain:
                $ref: '#/components/schemas/Plain'
          Plain:
            type: object
            properties:
              name:
                type: string
    `,
    path.join(__dirname, 'fixtures/refs/openapi.yaml')
  );

async function dereferencedSchemas() {
  const { bundle } = await bundleDocument({
    document: makeDocument(),
    externalRefResolver: new BaseResolver(),
    config: await createConfig({}),
    types: Oas3_1Types,
    dereference: true,
  });
  return (bundle.parsed as any).components.schemas;
}

async function unresolvedRefPointers() {
  const results = await lintDocument({
    externalRefResolver: new BaseResolver(),
    document: makeDocument(),
    config: await createConfig({ rules: { 'no-unresolved-refs': 'error' } }),
  });
  return results
    .filter((problem) => problem.ruleId === 'no-unresolved-refs')
    .map((problem) => problem.location[0].pointer);
}

describe('grader pilot: $ref resolution against enclosing schema $id', () => {
  it('control: resolves an ordinary #/components ref in a schema without $id', async () => {
    const schemas = await dereferencedSchemas();
    expect(schemas.Owner.properties.plain).toEqual({
      type: 'object',
      properties: { name: { type: 'string' } },
    });
    expect(await unresolvedRefPointers()).not.toContain(
      '#/components/schemas/Owner/properties/plain'
    );
  });

  it('resolves a local #/$defs fragment against the enclosing schema $id', async () => {
    const schemas = await dereferencedSchemas();
    expect(schemas.Pet.properties.collar).toEqual({
      type: 'object',
      properties: { size: { type: 'integer' } },
    });
  });

  it('resolves a relative ref against a relative child $id', async () => {
    const schemas = await dereferencedSchemas();
    expect(schemas.Pet.properties.harness.properties.tag).toEqual({
      $id: 'https://example.com/schemas/tag.json',
      type: 'object',
      properties: { code: { type: 'string' } },
    });
  });

  it('resolves #/$defs inside a nested $id schema to the nested scope, not the parent', async () => {
    const schemas = await dereferencedSchemas();
    expect(schemas.Pet.properties.harness.properties.buckle).toEqual({
      type: 'string',
      const: 'harness-buckle',
    });
  });

  it('resolves a ref to a URN $id declared in the same document', async () => {
    const schemas = await dereferencedSchemas();
    expect(schemas.Pet.properties.widget).toEqual({
      $id: 'urn:example:widget',
      type: 'object',
      properties: { id: { type: 'string' } },
    });
  });

  it('reports no unresolved refs for the whole fixture', async () => {
    expect(await unresolvedRefPointers()).toEqual([]);
  });
});
