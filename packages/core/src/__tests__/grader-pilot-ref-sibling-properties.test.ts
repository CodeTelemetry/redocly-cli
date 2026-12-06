// Test-only overlay for the Code Telemetry Grader pilot verifying Redocly/redocly-cli PR #3584
// (issue #3581). The same file runs unchanged on the merge base and on the PR head.
import { outdent } from 'outdent';

import { parseYamlToDocument } from '../../__tests__/utils.js';
import { bundleDocument } from '../bundle/bundle-document.js';
import { createConfig } from '../config/index.js';
import { Oas3Types } from '../index.js';
import { BaseResolver } from '../resolve.js';

const issueDocument = outdent`
  openapi: 3.1.0
  info:
    title: Sibling properties
    version: 1.0.0
  paths:
    /items:
      post:
        requestBody:
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Item'
                required: [name, id]
                properties:
                  id:
                    readOnly: true
        responses:
          '204':
            description: No content
  components:
    schemas:
      Item:
        type: object
        required: [id]
        properties:
          id:
            type: string
          name:
            type: string
`;

const originalItem = {
  type: 'object',
  required: ['id'],
  properties: {
    id: { type: 'string' },
    name: { type: 'string' },
  },
};

async function dereferenceIssueDocument() {
  const document = parseYamlToDocument(issueDocument, '');
  const parsed = document.parsed as any;
  const targetBefore = parsed.components.schemas.Item;
  const targetSnapshot = structuredClone(targetBefore);
  const { bundle, problems } = await bundleDocument({
    document,
    config: await createConfig({}),
    externalRefResolver: new BaseResolver(),
    dereference: true,
    types: Oas3Types,
  });
  const result = bundle.parsed as any;
  return {
    problems,
    targetBefore,
    targetSnapshot,
    schema: result.paths['/items'].post.requestBody.content['application/json'].schema,
    component: result.components.schemas.Item,
  };
}

describe('grader pilot #3584: dereferenced $ref with sibling properties', () => {
  it('keeps referenced properties, inherits id type, applies readOnly, merges required without duplicates', async () => {
    const { problems, schema } = await dereferenceIssueDocument();

    expect(problems).toHaveLength(0);
    expect(Object.keys(schema.properties).sort()).toEqual(['id', 'name']);
    expect(schema.properties.name).toEqual({ type: 'string' });
    expect(schema.properties.id).toEqual({ type: 'string', readOnly: true });
    expect(schema.required).toEqual(['id', 'name']);
    expect(schema.type).toBe('object');
    expect(schema.$ref).toBeUndefined();
  });

  it('does not mutate the reference target', async () => {
    const { targetBefore, targetSnapshot, schema, component } = await dereferenceIssueDocument();

    expect(targetSnapshot).toEqual(originalItem);
    expect(targetBefore).toEqual(originalItem);
    expect(component).toEqual(originalItem);
    expect(schema.properties).not.toBe(component.properties);
    expect(schema.properties.id).not.toBe(component.properties.id);
    expect(schema.required).not.toBe(component.required);
  });
});
