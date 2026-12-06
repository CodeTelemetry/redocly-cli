// Grader pilot test-only overlay for Redocly/redocly-cli PR #3304 (not part of the PR).
// Runs the same assertions as no-unresolved-refs-case-insensitive-fs.test.ts against a real
// case-insensitive, case-preserving directory (Linux tmpfs mounted with `casefold`, directory
// marked `chattr +F`), using the compiled @redocly/openapi-core from packages/core/lib.
// Usage: node grader-pilot/casefold-real-fs.mjs <empty casefolded directory>
import * as fs from 'node:fs';
import * as path from 'node:path';

import { createConfig, lint } from '../packages/core/lib/index.js';

const root = path.resolve(process.argv[2]);
const nested = path.join(root, 'fixtures', 'CaseDir', 'Nested');
fs.mkdirSync(nested, { recursive: true });
fs.writeFileSync(path.join(root, 'fixtures', 'ref.yaml'), 'test: 1\n');
fs.writeFileSync(path.join(nested, 'Pet.yaml'), 'type: object\n');

const probe = fs.existsSync(path.join(root, 'FIXTURES', 'REF.YAML'));
console.log(`case-insensitive lookup on ${root}: ${probe}`);

const config = await createConfig({ rules: { 'no-unresolved-refs': 'error' } });

async function lintRef(ref, index) {
  const file = path.join(root, `openapi-${index}.yaml`);
  fs.writeFileSync(
    file,
    `openapi: 3.0.0\npaths:\n  /test:\n    put:\n      requestBody:\n        $ref: '${ref}'\n`
  );
  const problems = await lint({ ref: file, config });
  return problems.map((problem) =>
    `${problem.ruleId}: ${problem.message}`.replaceAll(root + path.sep, '')
  );
}

const casingMessage = (ref, onDisk, segment) =>
  `no-unresolved-refs: Can't resolve $ref: '${ref}' doesn't match the casing on disk: use '${onDisk}' instead of '${segment}'`;

const cases = [
  ['correct casing: file', 'fixtures/ref.yaml', []],
  ['correct casing: nested', './fixtures/CaseDir/Nested/Pet.yaml', []],
  [
    'mis-cased file name',
    'fixtures/Ref.yaml',
    [casingMessage('fixtures/Ref.yaml', 'ref.yaml', 'Ref.yaml')],
  ],
  [
    'mis-cased directory',
    'Fixtures/ref.yaml',
    [casingMessage('Fixtures/ref.yaml', 'fixtures', 'Fixtures')],
  ],
  [
    'mis-cased nested directory',
    'fixtures/CaseDir/nested/Pet.yaml',
    [casingMessage('fixtures/CaseDir/nested/Pet.yaml', 'Nested', 'nested')],
  ],
  [
    'mis-cased nested file name',
    'fixtures/CaseDir/Nested/pet.yaml',
    [casingMessage('fixtures/CaseDir/Nested/pet.yaml', 'Pet.yaml', 'pet.yaml')],
  ],
  [
    'missing file',
    'fixtures/missing.yaml',
    [
      "no-unresolved-refs: Can't resolve $ref: ENOENT: no such file or directory 'fixtures/missing.yaml'",
    ],
  ],
];

let failed = probe ? 0 : 1;
for (const [index, [name, ref, expected]] of cases.entries()) {
  const actual = await lintRef(ref, index);
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} (${ref}): ${JSON.stringify(actual)}`);
}
console.log(`${cases.length - failed} passed, ${failed} failed, ${cases.length} cases`);
process.exitCode = failed === 0 ? 0 : 1;
