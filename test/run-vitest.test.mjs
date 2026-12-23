import {spawnSync}                                        from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir}                                           from 'node:os';
import {join, resolve}                                    from 'node:path';
import {after, before, describe, it}                      from 'node:test';
import assert                                             from 'node:assert/strict';

/**
 * The verdict, end to end: the script is run as the action runs it, and what it
 * tells the job, the comment, the summary and the outputs is read back. The four
 * have to agree, which no test of one module can show.
 */

const FAKE_RUNNER = resolve('test/fixtures/fake-runner.mjs');

let dir;

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'run-vitest-'));
});

after(() => {
  rmSync(dir, {recursive: true, force: true});
});

describe('a command that failed although every test in the report passed', () => {
  const modes = {
    'when the action ran the suite': () => launch('passed', 1),
    'when the caller ran it and handed over the outcome': () => report('passed', {INPUT_TEST_OUTCOME: 'failure'})
  };

  for (const [mode, act] of Object.entries(modes)) {
    it(`is red everywhere, ${mode}`, () => {
      const result = act();
      assert.equal(result.exitCode, 1);
      assert.equal(result.outputs.outcome, 'failed');
      assert.equal(result.outputs['tests-passed'], '11');
      assert.equal(result.outputs['tests-failed'], '0');
      assert.match(result.log, /^::error::Tests: the test command failed outside the tests\. See the job log\.$/m);
      assert.match(result.log, /:x: \*\*Tests failed\*\*: the test command failed outside the tests · 11 passed/);
      assert.match(result.summary, /^## :x: Tests failed \(11 passed/);
      assert.match(result.summary, /check the "Tests" job log/);
      assert.doesNotMatch(result.log + result.summary, /0 of 12|white_check_mark/);
    });
  }

  it('is reported without failing the job when `fail-on-error` is off', () => {
    const result = report('passed', {INPUT_TEST_OUTCOME: 'failure', INPUT_FAIL_ON_ERROR: 'false'});
    assert.equal(result.exitCode, 0);
    assert.equal(result.outputs.outcome, 'failed');
    assert.match(result.log, /^::warning::Tests: the test command failed outside the tests\./m);
    assert.match(result.summary, /^## :x: Tests failed/);
  });
});

describe('a run whose command and report agree', () => {
  it('is green when both passed', () => {
    const result = launch('passed', 0);
    assert.equal(result.exitCode, 0);
    assert.equal(result.outputs.outcome, 'passed');
    assert.match(result.log, /:white_check_mark: \*\*Tests passed\*\*/);
    assert.match(result.summary, /^## :white_check_mark: Tests passed/);
  });

  it('names the failed tests when both failed', () => {
    const result = launch('failed', 1);
    assert.equal(result.exitCode, 1);
    assert.match(result.log, /^::error::Tests: 2 of 5 test\(s\) failed\./m);
    assert.match(result.log, /handleOrder marks every answer it gives itself/);
    assert.doesNotMatch(result.log + result.summary, /outside the tests|No test failed/);
  });

  for (const [what, fixture] of [['never ran', 'suite-crash'], ['ran and then broke in a hook', 'hook-crash']]) {
    it(`names a file that ${what}, without saying which of the two it was`, () => {
      const result = launch(fixture, 1);
      assert.equal(result.exitCode, 1);
      assert.match(result.log, /^::error::Tests: 1 test file\(s\) failed outside their tests\./m);
      assert.match(result.log, /^- `.+` — failed outside its tests$/m);
      assert.doesNotMatch(result.log + result.summary, /failed to run/);
    });
  }

  it('says that no test file ran, rather than blaming an unhandled error or coverage', () => {
    const result = launch('no-files', 1);
    assert.equal(result.exitCode, 1);
    assert.match(result.log, /^::error::Tests: no test file ran\./m);
    assert.match(result.log, /:x: \*\*Tests failed\*\*: no test file ran/);
    assert.match(result.summary, /file patterns matched none/);
    assert.doesNotMatch(result.log + result.summary, /unhandled error|coverage/);
  });
});

describe('a report handed over without an outcome', () => {
  it('is green when the report is', () => {
    const result = report('passed');
    assert.equal(result.exitCode, 0);
    assert.equal(result.outputs.outcome, 'passed');
  });

  it('is red when the report is', () => {
    const result = report('failed');
    assert.equal(result.exitCode, 1);
    assert.equal(result.outputs.outcome, 'failed');
  });
});

/**
 * Has the action run a suite that writes `fixture` and exits with `exitCode`.
 *
 * @param {string} fixture Report fixture the suite writes
 * @param {number} exitCode What the suite exits with
 * @return {{ exitCode: number, log: string, summary: string, outputs: Record<string, string> }} What the action did
 */
function launch(fixture, exitCode) {
  return runAction({
    INPUT_INSTALL: 'false',
    INPUT_TEST_COMMAND: `"${process.execPath}" "${FAKE_RUNNER}" ${fixture} ${exitCode}`,
    INPUT_RESULTS_FILE: join(dir, 'results.json')
  });
}

/**
 * Has the action report a file somebody else's run wrote.
 *
 * @param {string} fixture Report fixture to hand over
 * @param {Record<string, string>} [inputs] Further `INPUT_*` variables
 * @return {{ exitCode: number, log: string, summary: string, outputs: Record<string, string> }} What the action did
 */
function report(fixture, inputs = {}) {
  return runAction({INPUT_RUN: 'false', INPUT_RESULTS_FILE: resolve(`test/fixtures/${fixture}.json`), ...inputs});
}

/**
 * Runs the action's script with no pull request to comment on, so the comment
 * it would have posted is in the log instead.
 *
 * @param {Record<string, string>} inputs The `INPUT_*` variables
 * @return {{ exitCode: number, log: string, summary: string, outputs: Record<string, string> }} What the action did
 */
function runAction(inputs) {
  const outputPath = join(dir, 'output');
  const summaryPath = join(dir, 'summary');
  writeFileSync(outputPath, '');
  writeFileSync(summaryPath, '');

  // Built from nothing rather than from this process's environment: under
  // Actions that carries a repository and a token, and the test would post.
  const {status, stdout, stderr} = spawnSync(process.execPath, ['scripts/run-vitest.mjs'], {
    encoding: 'utf8',
    env: {PATH: process.env.PATH, GITHUB_OUTPUT: outputPath, GITHUB_STEP_SUMMARY: summaryPath, ...inputs}
  });

  const outputs = {};
  for (const [, name, value] of readFileSync(outputPath, 'utf8').matchAll(/^(.+)<<(?:.+)\n(.*)\n/gm)) {
    outputs[name] = value;
  }
  return {exitCode: status, log: stdout + stderr, summary: readFileSync(summaryPath, 'utf8'), outputs};
}
