import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { getCommandOutput, getParams } from '../../helpers.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Grader pilot overlay for PR #3535: the same assertions run on the baseline and the candidate.
function runWorkflow(inputs: string[]) {
  const indexEntryPoint = join(process.cwd(), 'packages/cli/lib/index.js');
  const fixturesPath = join(__dirname, 'pilot-3535-input-formats.arazzo.yaml');
  const inputArgs = inputs.flatMap((input) => ['--input', input]);
  return getCommandOutput(getParams(indexEntryPoint, ['respect', fixturesPath, ...inputArgs]));
}

test('pilot-3535: warns about an invalid date and an out-of-range int32, and still runs the workflow', () => {
  const output = runWorkflow([
    'search=mermaid-treasure-latte',
    'startDate=yesterday',
    'limit=3000000000',
  ]);

  expect(output).toContain(
    `Workflow "search-menu" runs with inputs that don't match its inputs schema: inputs/startDate must match format "date", inputs/limit must match format "int32".`
  );
  expect(output).toContain('Workflows: 1 passed, 1 total');
  expect(output).toContain('Steps: 1 passed, 1 total');
  expect(output).toMatch(/Exit code: 0$/);
}, 60_000);

// `formatMinimum` is not tested here: the Arazzo struct rule rejects it in workflow inputs before Respect runs.
test('pilot-3535: does not warn about valid inputs or a localhost URL', () => {
  const output = runWorkflow([
    'search=mermaid-treasure-latte',
    'startDate=2026-01-15',
    'limit=42',
    'callbackUrl=http://localhost:3000/hooks',
  ]);

  expect(output).not.toContain("don't match its inputs schema");
  expect(output).not.toContain('unknown format');
  expect(output).toContain('Workflows: 1 passed, 1 total');
  expect(output).toContain('Steps: 1 passed, 1 total');
  expect(output).toMatch(/Exit code: 0$/);
}, 60_000);
