// Test-only overlay for the verification of PR #3470 (not part of the upstream PR).
// It runs `respect --json-output` against a local HTTP server and checks the workflow
// inputs and outputs and the step outputs written to the JSON logs. All values are synthetic.
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const FAKE_PASSWORD = 'FAKE-SENTINEL-PASSWORD-7f3a';
const FAKE_TOKEN = 'FAKE-SENTINEL-TOKEN-91c2';
// respect masks password-format inputs and response fields named `token`
const MASK = '********';

function openApi(port: number) {
  return `openapi: 3.1.0
info:
  title: Local echo API
  version: 1.0.0
servers:
  - url: http://127.0.0.1:${port}
paths:
  /login:
    post:
      operationId: login
      requestBody:
        content:
          application/json:
            schema:
              type: object
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                properties:
                  token:
                    type: string
  /echo:
    get:
      operationId: echo
      parameters:
        - in: query
          name: value
          schema:
            type: string
      responses:
        '200':
          description: OK
          content:
            application/json:
              schema:
                type: object
                properties:
                  value:
                    type: string
`;
}

const ARAZZO = `arazzo: 1.0.1
info:
  title: Local JSON logs inputs and outputs
  version: 1.0.0
sourceDescriptions:
  - name: local-api
    type: openapi
    url: api.yaml
workflows:
  - workflowId: main
    inputs:
      type: object
      properties:
        user:
          type: string
        password:
          type: string
          format: password
        region:
          type: string
          default: eu
    steps:
      - stepId: login
        operationId: login
        requestBody:
          contentType: application/json
          payload:
            user: $inputs.user
        successCriteria:
          - condition: $statusCode == 200
        outputs:
          token: $response.body#/token
          user: $inputs.user
          sentPassword: $inputs.password
      - stepId: ping
        operationId: echo
        parameters:
          - in: query
            name: value
            value: ping
        successCriteria:
          - condition: $statusCode == 200
      - stepId: child-first
        workflowId: child
        parameters:
          - name: value
            value: first
      - stepId: child-default
        workflowId: child
    outputs:
      token: $steps.login.outputs.token
      user: $inputs.user
      region: $inputs.region
  - workflowId: child
    inputs:
      type: object
      properties:
        value:
          type: string
          default: child-default
    steps:
      - stepId: echo
        operationId: echo
        parameters:
          - in: query
            name: value
            value: $inputs.value
        successCriteria:
          - condition: $statusCode == 200
        outputs:
          echoed: $response.body#/value
    outputs:
      echoed: $steps.echo.outputs.echoed
  - workflowId: no-io
    steps:
      - stepId: ping
        operationId: echo
        parameters:
          - in: query
            name: value
            value: plain
        successCriteria:
          - condition: $statusCode == 200
`;

function startServer(): Promise<Server> {
  const server = createServer((request, response) => {
    const url = new URL(request.url || '/', 'http://127.0.0.1');
    response.setHeader('content-type', 'application/json');
    if (url.pathname === '/login') {
      request.resume();
      request.on('end', () => response.end(JSON.stringify({ token: FAKE_TOKEN })));
      return;
    }
    response.end(JSON.stringify({ value: url.searchParams.get('value') }));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

type JsonStep = Record<string, any>;

function findStep(steps: JsonStep[], stepId: string): JsonStep {
  const step = steps.find((entry) => entry.stepId === stepId);
  if (!step) throw new Error(`step ${stepId} not found`);
  return step;
}

test('JSON logs hold per-run workflow inputs and outputs and step outputs', async () => {
  const server = await startServer();
  const dir = mkdtempSync(join(tmpdir(), 'respect-json-io-'));
  const jsonOutputPath = join(dir, 'logs.json');
  try {
    writeFileSync(join(dir, 'api.yaml'), openApi((server.address() as AddressInfo).port));
    writeFileSync(join(dir, 'local.arazzo.yaml'), ARAZZO);

    await execFileAsync(
      'node',
      [
        join(process.cwd(), 'packages/cli/lib/index.js'),
        'respect',
        join(dir, 'local.arazzo.yaml'),
        '--workflow',
        'main',
        '--workflow',
        'no-io',
        '--input',
        JSON.stringify({ user: 'synthetic-user', password: FAKE_PASSWORD }),
        '--json-output',
        jsonOutputPath,
      ],
      {
        env: {
          ...process.env,
          NODE_ENV: 'test',
          NO_COLOR: 'TRUE',
          FORCE_COLOR: '0',
          REDOCLY_TELEMETRY: 'off',
        },
      }
    );

    const rawLogs = readFileSync(jsonOutputPath, 'utf-8');
    // secret masking: the fake password never reaches the file
    expect(rawLogs).not.toContain(FAKE_PASSWORD);
    expect(rawLogs).not.toContain(FAKE_TOKEN);

    const logs = JSON.parse(rawLogs);
    const workflows: JsonStep[] = Object.values(logs.files as Record<string, any>)[0]
      .executedWorkflows;
    const main = workflows.find((workflow) => workflow.workflowId === 'main')!;
    const noIo = workflows.find((workflow) => workflow.workflowId === 'no-io')!;

    // inputs after overrides (user, password) and schema defaults (region)
    expect(main.inputs).toEqual({ user: 'synthetic-user', password: '********', region: 'eu' });
    expect(main.outputs).toEqual({ token: MASK, user: 'synthetic-user', region: 'eu' });

    expect(findStep(main.executedSteps, 'login').outputs).toEqual({
      token: MASK,
      user: 'synthetic-user',
      sentPassword: '********',
    });
    // a step without `outputs` has no outputs key
    expect(findStep(main.executedSteps, 'ping')).not.toHaveProperty('outputs');

    // two runs of the same child workflow keep their own inputs and outputs
    const childFirst = findStep(main.executedSteps, 'child-first');
    const childDefault = findStep(main.executedSteps, 'child-default');
    expect(childFirst.inputs).toEqual({ value: 'first' });
    expect(childFirst.outputs).toEqual({ echoed: 'first' });
    expect(findStep(childFirst.executedSteps, 'echo').outputs).toEqual({ echoed: 'first' });
    expect(childDefault.inputs).toEqual({ value: 'child-default' });
    expect(childDefault.outputs).toEqual({ echoed: 'child-default' });
    expect(findStep(childDefault.executedSteps, 'echo').outputs).toEqual({
      echoed: 'child-default',
    });

    // a workflow without inputs or outputs has neither key
    expect(noIo).not.toHaveProperty('inputs');
    expect(noIo).not.toHaveProperty('outputs');
    expect(findStep(noIo.executedSteps, 'ping')).not.toHaveProperty('outputs');
  } finally {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  }
}, 60_000);
