// Grader pilot test-only overlay for Redocly/redocly-cli PR #3304 (not part of the PR).
// Linux file systems are case-sensitive, so a mis-cased $ref already fails there.
// To reproduce issue #1326 (macOS/Windows), this file replaces `node:fs` with a thin wrapper that
// resolves each path segment case-insensitively, the way APFS/NTFS do by default.
// Directory listings still return the names as stored on disk, as on those file systems.
import type * as NodeFs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { outdent } from 'outdent';

import { parseYamlToDocument } from '../../../../__tests__/utils.js';
import { createConfig } from '../../../config/index.js';
import { lintDocument } from '../../../lint.js';
import { BaseResolver } from '../../../resolve.js';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof NodeFs>();

  const foldPath = (input: unknown): unknown => {
    if (typeof input !== 'string' || !path.isAbsolute(input)) return input;
    const segments = path.resolve(input).split(path.sep).filter(Boolean);
    let current: string = path.sep;
    for (const segment of segments) {
      const exact = path.join(current, segment);
      if (actual.existsSync(exact)) {
        current = exact;
        continue;
      }
      let entries: string[];
      try {
        entries = actual.readdirSync(current);
      } catch {
        return input;
      }
      const match = entries.find((entry) => entry.toLowerCase() === segment.toLowerCase());
      if (match === undefined) return input;
      current = path.join(current, match);
    }
    return current;
  };

  const wrap =
    <F extends (...args: any[]) => any>(fn: F) =>
    (first: unknown, ...rest: unknown[]) =>
      fn(foldPath(first), ...rest);

  const overrides = {
    existsSync: wrap(actual.existsSync),
    lstatSync: wrap(actual.lstatSync),
    statSync: wrap(actual.statSync),
    readFileSync: wrap(actual.readFileSync),
    readdirSync: wrap(actual.readdirSync),
    promises: { ...actual.promises, readFile: wrap(actual.promises.readFile) },
  };

  return { ...actual, ...overrides, default: { ...actual, ...overrides } };
});

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function lintRefs(refs: string[]) {
  const document = parseYamlToDocument(
    outdent`
      openapi: 3.0.0
      paths:
        '/test':
          put:
            requestBody:
              content:
                application/json:
                  schema:
                    oneOf:
      ${refs.map((ref) => `                - $ref: '${ref}'`).join('\n')}
    `,
    path.join(__dirname, 'foobar.yaml')
  );

  const results = await lintDocument({
    externalRefResolver: new BaseResolver(),
    document,
    config: await createConfig({ rules: { 'no-unresolved-refs': 'error' } }),
  });

  return results.map((problem) =>
    `${problem.ruleId}: ${problem.message}`.replaceAll(__dirname + path.sep, '')
  );
}

describe('no-unresolved-refs on an emulated case-insensitive file system', () => {
  it('emulates case-insensitive lookups (overlay sanity check)', async () => {
    const fs = await import('node:fs');
    expect(fs.existsSync(path.join(__dirname, 'FIXTURES/REF.YAML'))).toBe(true);
    expect(fs.readFileSync(path.join(__dirname, 'Fixtures/caseDIR/nested/pet.yaml'), 'utf-8')).toBe(
      'type: object\n'
    );
  });

  it('resolves refs whose casing matches the files on disk', async () => {
    expect(
      await lintRefs([
        'fixtures/ref.yaml',
        './fixtures/CaseDir/Nested/Pet.yaml',
        '../__tests__/fixtures/ref.yaml',
      ])
    ).toEqual([]);
  });

  it('reports a ref whose file name casing differs from the file on disk', async () => {
    expect(await lintRefs(['fixtures/Ref.yaml'])).toEqual([
      "no-unresolved-refs: Can't resolve $ref: 'fixtures/Ref.yaml' doesn't match the casing on disk: use 'ref.yaml' instead of 'Ref.yaml'",
    ]);
  });

  it('reports a ref whose directory casing differs from the directory on disk', async () => {
    expect(await lintRefs(['Fixtures/ref.yaml'])).toEqual([
      "no-unresolved-refs: Can't resolve $ref: 'Fixtures/ref.yaml' doesn't match the casing on disk: use 'fixtures' instead of 'Fixtures'",
    ]);
  });

  it('reports a ref whose nested directory casing differs from the directory on disk', async () => {
    expect(await lintRefs(['fixtures/CaseDir/nested/Pet.yaml'])).toEqual([
      "no-unresolved-refs: Can't resolve $ref: 'fixtures/CaseDir/nested/Pet.yaml' doesn't match the casing on disk: use 'Nested' instead of 'nested'",
    ]);
  });

  it('reports a ref whose nested file casing differs from the file on disk', async () => {
    expect(await lintRefs(['fixtures/CaseDir/Nested/pet.yaml'])).toEqual([
      "no-unresolved-refs: Can't resolve $ref: 'fixtures/CaseDir/Nested/pet.yaml' doesn't match the casing on disk: use 'Pet.yaml' instead of 'pet.yaml'",
    ]);
  });

  it('keeps the missing-file diagnostic for a file that does not exist in any casing', async () => {
    expect(await lintRefs(['fixtures/missing.yaml'])).toEqual([
      "no-unresolved-refs: Can't resolve $ref: ENOENT: no such file or directory 'fixtures/missing.yaml'",
    ]);
  });
});
