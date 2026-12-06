// Grader pilot overlay (not part of upstream PR #3548): issue #3515. A `$ref` that points
// below a component schema (`#/components/schemas/Order/properties/customer`) has no named
// type, so the generated client must not reference one. We generate a single-file client and
// strict-`tsc` it, and check that an ordinary component `$ref` still uses the named type.

import { generateClient } from '@redocly/client-generator';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expectStrictTscPasses } from '../helpers/helpers.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixture = join(__dirname, '../fixtures', 'nested-schema-ref.yaml');

describe('generate-client $ref below a component schema', () => {
  let dir = '';

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('emits no undeclared type for a nested pointer; strict tsc passes', async () => {
    dir = mkdtempSync(join(tmpdir(), 'ots-nested-ref-'));
    const entry = join(dir, 'client.ts');
    await generateClient({ api: fixture, output: entry });
    const source = readFileSync(entry, 'utf-8');

    expect(source).not.toMatch(/:\s*customer\b/i);
    expect(source).toMatch(/order\??:\s*Order\b/);

    expectStrictTscPasses(dir);
  });

  // Characterization: through `generateClient`, the core resolver rejects a nested pointer
  // that points at itself before the generator sees it, on the baseline and on the PR.
  it('rejects a nested pointer that points at itself before generation', async () => {
    dir = mkdtempSync(join(tmpdir(), 'ots-nested-ref-loop-'));
    const loopFixture = join(__dirname, '../fixtures', 'nested-schema-ref-loop.yaml');
    await expect(
      generateClient({ api: loopFixture, output: join(dir, 'client.ts') })
    ).rejects.toThrow('Self-referencing circular pointer');
  });
});
