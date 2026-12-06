// Test-only overlay for verifying PR #3549 (issue #3514): a request body or success response
// written as an inline `allOf` with a `$ref` member must drop that member's readOnly
// (request) or writeOnly (response) properties, while a plain `$ref` body keeps working.
// The generated client and a consumer that relies on those types must pass strict tsc.

import { generateClient } from '@redocly/client-generator';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expectStrictTscPasses } from '../helpers/helpers.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixture = join(__dirname, '../fixtures', 'allof-directional.yaml');

const consumer = `import type {
  CreatePetBody,
  CreatePetPlainBody,
  CreatePetResult,
  GetUserResult,
} from './client.js';

export const body: CreatePetBody = { name: 'Rex', note: 'from the shelter' };
// @ts-expect-error id is readOnly, so a create body must not accept it
export const bodyWithId: CreatePetBody = { id: '1', name: 'Rex', note: 'n' };
// @ts-expect-error the inline member's required note survives
export const bodyWithoutNote: CreatePetBody = { name: 'Rex' };

export const plain: CreatePetPlainBody = { name: 'Rex' };
// @ts-expect-error a plain $ref body still drops readOnly id
export const plainWithId: CreatePetPlainBody = { id: '1', name: 'Rex' };

export const created: CreatePetResult = { id: '1', name: 'Rex' };

export const user: GetUserResult = { email: 'a@example.com', extra: 'x' };
// @ts-expect-error password is writeOnly, so a success response must not promise it
export const userWithPassword: GetUserResult = { email: 'a@example.com', password: 'p' };
export const passwordInResponse: 'password' extends keyof GetUserResult ? true : false = false;
`;

describe('generate-client inline allOf with readOnly / writeOnly members', () => {
  let dir = '';

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('omits directional properties of a $ref member; strict tsc passes with a consumer', async () => {
    dir = mkdtempSync(join(tmpdir(), 'allof-directional-'));
    await generateClient({ api: fixture, output: join(dir, 'client.ts') });
    writeFileSync(join(dir, 'consumer.ts'), consumer, 'utf-8');
    expectStrictTscPasses(dir);
  });

  it('spreads the allOf body in a flat call; strict tsc passes', async () => {
    dir = mkdtempSync(join(tmpdir(), 'allof-directional-flat-'));
    await generateClient({ api: fixture, output: join(dir, 'client.ts'), argsStyle: 'flat' });
    writeFileSync(
      join(dir, 'consumer.ts'),
      `import { createPet } from './client.js';
export const call = () => createPet({ name: 'Rex', note: 'n' });
// @ts-expect-error id is readOnly
export const callWithId = () => createPet({ id: '1', name: 'Rex', note: 'n' });
`,
      'utf-8'
    );
    expectStrictTscPasses(dir);
  });
});
