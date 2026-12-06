// Test-only overlay for the independent verification of Redocly/redocly-cli PR #3473
// (Code Telemetry grader pilot). The same file runs on the baseline and on the PR head.
import { generateClient } from '@redocly/client-generator';
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { copyConsumer, expectStrictTscPasses } from '../../helpers/helpers.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const driver = `
import {
  MenuItemSchema,
  AnyMenuItemSchema,
  PartialMappingSchema,
  MismatchedMappingSchema,
  OptionalDiscriminatorSchema,
} from './client.zod.ts';

const tea = { category: 'beverage', name: 'Tea', price: 2, size: 'small' };
const juice = { category: 'drink', name: 'Juice', price: 3, size: 'large' };
const cake = { category: 'dessert', name: 'Cake', price: 4, sugarFree: false };
const snack = { category: 'snack', name: 'Chips', price: 1 };
const badSize = { category: 'beverage', name: 'Tea', price: 2, size: 'huge' };
const noCategory = { name: 'Tea', price: 2, size: 'small' };

const describe = (schema, value) => {
  const result = schema.safeParse(value);
  if (result.success) return { ok: true };
  const [issue] = result.error.issues;
  return { ok: false, code: issue.code, path: issue.path };
};

console.log(JSON.stringify({
  menuItem: {
    tea: describe(MenuItemSchema, tea),
    juice: describe(MenuItemSchema, juice),
    cake: describe(MenuItemSchema, cake),
    snack: describe(MenuItemSchema, snack),
    noCategory: describe(MenuItemSchema, noCategory),
    badSize: describe(MenuItemSchema, badSize),
  },
  anyMenuItem: {
    tea: describe(AnyMenuItemSchema, tea),
    cake: describe(AnyMenuItemSchema, cake),
    snack: describe(AnyMenuItemSchema, snack),
    badSize: describe(AnyMenuItemSchema, badSize),
  },
  fallbacks: {
    partialCake: describe(PartialMappingSchema, cake),
    partialSnack: describe(PartialMappingSchema, snack),
    mismatchedCake: describe(MismatchedMappingSchema, cake),
    mismatchedBadSize: describe(MismatchedMappingSchema, badSize),
    optionalNoCategory: describe(OptionalDiscriminatorSchema, { name: 'Chips' }),
  },
}));
`;

describe('generate-client zod generator — discriminated unions (PR #3473 verification)', () => {
  let dir = '';

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('emits z.discriminatedUnion only for eligible unions and parses values with zod 4', async () => {
    dir = copyConsumer(join(__dirname, 'consumer'));
    await generateClient({
      api: join(__dirname, 'discriminated-union.yaml'),
      output: join(dir, 'client.ts'),
      generators: ['typescript', 'zod'],
    });

    const source = readFileSync(join(dir, 'client.zod.ts'), 'utf-8');
    const schemaLine = (name: string) =>
      source.split('\n').find((line) => line.startsWith(`export const ${name}Schema = `));

    expect(schemaLine('MenuItem')).toMatch(/= z\.discriminatedUnion\("category", \[/);
    expect(schemaLine('AnyMenuItem')).toMatch(/= z\.discriminatedUnion\("category", \[/);
    expect(schemaLine('PartialMapping')).toMatch(/= z\.union\(\[/);
    expect(schemaLine('MismatchedMapping')).toMatch(/= z\.union\(\[/);
    expect(schemaLine('OptionalDiscriminator')).toMatch(/= z\.union\(\[/);

    expectStrictTscPasses(dir, ['client.zod.ts']);

    writeFileSync(join(dir, 'driver.mjs'), driver, 'utf-8');
    const run = spawnSync('node', ['driver.mjs'], { cwd: dir, encoding: 'utf-8' });
    expect(run.status, run.stderr).toBe(0);
    const results = JSON.parse(run.stdout);

    // Valid members of every mapped value parse; others are rejected.
    expect(results.menuItem.tea).toEqual({ ok: true });
    expect(results.menuItem.juice).toEqual({ ok: true });
    expect(results.menuItem.cake).toEqual({ ok: true });
    expect(results.menuItem.snack.ok).toBe(false);
    expect(results.menuItem.noCategory.ok).toBe(false);
    expect(results.anyMenuItem.tea).toEqual({ ok: true });
    expect(results.anyMenuItem.cake).toEqual({ ok: true });
    expect(results.anyMenuItem.snack.ok).toBe(false);

    // The discriminant selects one branch, so the error names that branch's failing field.
    expect(results.menuItem.badSize).toMatchObject({ ok: false, path: ['size'] });
    expect(results.anyMenuItem.badSize).toMatchObject({ ok: false, path: ['size'] });

    // Fallback z.union keeps the plain union behavior.
    expect(results.fallbacks.partialCake).toEqual({ ok: true });
    expect(results.fallbacks.partialSnack.ok).toBe(false);
    expect(results.fallbacks.mismatchedCake).toEqual({ ok: true });
    expect(results.fallbacks.mismatchedBadSize).toMatchObject({ ok: false, code: 'invalid_union' });
    expect(results.fallbacks.optionalNoCategory).toEqual({ ok: true });
  });

  it('type-checks when the mapping names only some of the values a member pins', async () => {
    dir = copyConsumer(join(__dirname, 'consumer'));
    await generateClient({
      api: join(__dirname, 'discriminated-union-subset.yaml'),
      output: join(dir, 'client.ts'),
      generators: ['typescript', 'zod'],
    });

    expectStrictTscPasses(dir, ['client.zod.ts']);
  });
});
