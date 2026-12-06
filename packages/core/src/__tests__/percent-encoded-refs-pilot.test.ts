import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { outdent } from 'outdent';

import { parseYamlToDocument } from '../../__tests__/utils.js';
import { resolveDocument, BaseResolver } from '../resolve.js';
import { normalizeTypes } from '../types/index.js';
import { Oas3Types } from '../types/oas3.js';

// Grader pilot overlay (test-only) for Redocly/redocly-cli#3403.
// Every fixture is created in a fresh temporary directory.
describe('percent-encoded local refs (pilot overlay)', () => {
  let dir: string;
  let base: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'redocly-3403-'));
    base = path.join(dir, 'openapi.yaml');
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function write(name: string, content: string) {
    fs.writeFileSync(path.join(dir, name), content);
  }

  async function resolveRef(ref: string) {
    const rootDocument = parseYamlToDocument(
      outdent`
        openapi: 3.0.0
        components:
          $ref: "${ref}"
      `,
      base
    );
    const resolvedRefs = await resolveDocument({
      rootDocument,
      externalRefResolver: new BaseResolver(),
      rootType: normalizeTypes(Oas3Types).Root,
    });
    return Array.from(resolvedRefs.values()).pop()!;
  }

  it('decodes an encoded ref to a file with literal braces', async () => {
    write('users_{id}.yaml', 'type: string\n');
    const resolver = new BaseResolver();
    expect(resolver.resolveExternalRef(base, './users_%7Bid%7D.yaml')).toBe(
      path.join(dir, 'users_{id}.yaml')
    );
    const resolved = await resolveRef('./users_%7Bid%7D.yaml');
    expect(resolved.error).toBeUndefined();
    expect(resolved.node).toEqual({ type: 'string' });
  });

  it('decodes an encoded space when only the decoded file exists', async () => {
    write('menu items.yaml', 'type: integer\n');
    const resolved = await resolveRef('./menu%20items.yaml');
    expect(resolved.error).toBeUndefined();
    expect(resolved.node).toEqual({ type: 'integer' });
  });

  it('uses the literal encoded file when both spellings exist', async () => {
    write('menu%20items.yaml', 'type: boolean\n');
    write('menu items.yaml', 'type: integer\n');
    const resolver = new BaseResolver();
    expect(resolver.resolveExternalRef(base, './menu%20items.yaml')).toBe(
      path.join(dir, 'menu%20items.yaml')
    );
    const resolved = await resolveRef('./menu%20items.yaml');
    expect(resolved.error).toBeUndefined();
    expect(resolved.node).toEqual({ type: 'boolean' });
  });

  it('uses the literal encoded file when only it exists', async () => {
    write('menu%20items.yaml', 'type: boolean\n');
    const resolved = await resolveRef('./menu%20items.yaml');
    expect(resolved.error).toBeUndefined();
    expect(resolved.node).toEqual({ type: 'boolean' });
  });

  it('keeps the written path and reports unresolved when no file exists', async () => {
    const resolver = new BaseResolver();
    expect(resolver.resolveExternalRef(base, './missing%20file.yaml')).toBe(
      path.join(dir, 'missing%20file.yaml')
    );
    const resolved = await resolveRef('./missing%20file.yaml');
    expect(resolved.error).toBeDefined();
    expect(resolved.node).toBeUndefined();
  });

  it('does not throw on a malformed percent sequence and reports unresolved', async () => {
    const resolver = new BaseResolver();
    expect(resolver.resolveExternalRef(base, './bad%ZZname%E0%A4%A.yaml')).toBe(
      path.join(dir, 'bad%ZZname%E0%A4%A.yaml')
    );
    const resolved = await resolveRef('./bad%ZZname%E0%A4%A.yaml');
    expect(resolved.error).toBeDefined();
  });

  it('resolves a malformed percent sequence when that literal file exists', async () => {
    write('bad%ZZname.yaml', 'type: number\n');
    const resolved = await resolveRef('./bad%ZZname.yaml');
    expect(resolved.error).toBeUndefined();
    expect(resolved.node).toEqual({ type: 'number' });
  });

  it('keeps a root path with a percent sign as written', () => {
    const resolver = new BaseResolver();
    expect(resolver.resolveExternalRef(null, 'my%20api.yaml')).toBe(
      path.resolve(process.cwd(), 'my%20api.yaml')
    );
  });
});
