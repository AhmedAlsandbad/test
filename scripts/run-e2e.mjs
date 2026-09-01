/**
 * End-to-end test runner.
 *
 * Starts the local image-source stub, checks the app and database are actually
 * reachable, then runs the API and browser suites. The stub is always torn down,
 * including on failure, so a run never leaves a listener behind.
 *
 *   npm run test:e2e
 *
 * The app must already be running with its image provider pointed at the stub:
 *
 *   OPENVERSE_API_BASE=http://127.0.0.1:4010/ npm start
 *
 * Prerequisites are verified up front and reported plainly rather than
 * surfacing later as a wall of timeouts.
 */

import { spawn } from 'node:child_process';
import { startImageSourceStub } from '../test/e2e/image-source-stub.mjs';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3000';
const STUB_PORT = Number(process.env.E2E_STUB_PORT ?? 4010);

const SUITES = ['test/e2e/ad-spy-api.e2e.mjs', 'test/e2e/ad-spy-ui.e2e.mjs'];

function run(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: 'inherit' });
    child.on('close', (code) => resolve(code ?? 1));
  });
}

async function checkPrerequisites() {
  const problems = [];

  try {
    const response = await fetch(`${BASE_URL}/login`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) problems.push(`${BASE_URL} responded ${response.status}`);
  } catch {
    problems.push(`the app is not reachable at ${BASE_URL} — start it with \`npm start\``);
  }

  // A login round-trip proves the database is up and seeded, which a bare page
  // fetch does not.
  try {
    const response = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'marketer1@makhazen.sa', password: 'demo1234' }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      problems.push(
        'the demo login failed — is the database running and seeded? (`npm run db:migrate && npm run db:seed`)',
      );
    }
  } catch {
    problems.push('the login endpoint could not be reached');
  }

  return problems;
}

const stub = await startImageSourceStub({ port: STUB_PORT });
console.log(`image source stub listening on ${stub.url}`);

let exitCode = 0;
try {
  const problems = await checkPrerequisites();
  if (problems.length > 0) {
    console.error('\nCannot run end-to-end tests:');
    for (const problem of problems) console.error(`  - ${problem}`);
    exitCode = 1;
  } else {
    for (const suite of SUITES) {
      console.log(`\n── ${suite} ─────────────────────────────`);
      // Serialised: both suites drive shared database state.
      const code = await run('node', ['--test', '--test-concurrency=1', suite]);
      if (code !== 0) exitCode = code;
    }

    if (stub.requestCount === 0) {
      console.warn(
        '\nNote: the image stub was never called — the app is probably not pointed at it, ' +
          'so the CONNECTED path was skipped rather than verified.',
      );
    }
  }
} finally {
  await stub.close();
}

process.exit(exitCode);
