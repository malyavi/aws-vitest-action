import {commentConfig, updateCommentSection}                from '../lib/comment.mjs';
import {resolveConfig, testArgs}                            from '../lib/config.mjs';
import {error, setOutput, summary, warn}                    from '../lib/core.mjs';
import {runCommandLine}                                     from '../lib/exec.mjs';
import {failureMessage}                                     from '../lib/inputs.mjs';
import {renderComment, renderMissingResults, renderSummary} from '../lib/report.mjs';
import {failureReason, readResults, runPassed, summarize}   from '../lib/results.mjs';

/**
 * Runs a Vitest suite and reports it: as this job's verdict, as a section of
 * the shared pull request comment, and as the job summary.
 *
 * A run is red when its command failed or its report says it did. Neither covers
 * for the other: an error outside a test fails the command and leaves the report
 * green, and a caller handing over a report may not say how its command ended.
 * Everything after that verdict is reporting, and reporting never changes it.
 */

/**
 * Installs, runs, reports.
 *
 * @return {Promise<void>}
 */
async function main() {
  const config = resolveConfig();
  const comment = commentConfig();

  let outcome = config.testOutcome;
  if (config.run) {
    outcome = await runSuite(config);
  }

  const results = await readResults(config.resultsPath);
  if (!results) {
    // No file means the runner stopped before writing one — a configuration or
    // module-resolution failure rather than a test failure. There are no
    // numbers to report, so point at the log.
    await updateCommentSection(config.section, renderMissingResults({
      label: config.label,
      outcome,
      path: config.resultsFile
    }), comment);
    await publish({outcome: 'failed', results: null, resultsPath: config.resultsPath});
    if (config.failOnError) {
      error(`${config.label}: the run produced no results file at ${config.resultsFile}.`);
      process.exitCode = 1;
    }
    return;
  }

  await updateCommentSection(config.section, renderComment(results, {...config, outcome}), comment);
  await summary(renderSummary(results, {...config, outcome}));

  const passed = runPassed(results, outcome);
  await publish({outcome: passed ? 'passed' : 'failed', results, resultsPath: config.resultsPath});

  if (!passed) {
    const message = `${config.label}: ${failureReason(results)}. See the job log.`;
    if (config.failOnError) {
      error(message);
      process.exitCode = 1;
    } else {
      warn(`${message} \`fail-on-error\` is off, so this does not fail the run.`);
    }
  }
}

/**
 * Installs the dependencies and runs the suite.
 *
 * The runner's non-zero exit is caught rather than thrown: a failing suite is
 * an expected outcome of this action, and the report has to be written before
 * the run is failed. `main` turns the outcome back into a failure at its end,
 * whatever the results the runner wrote say.
 *
 * @param {object} config Resolved configuration
 * @return {Promise<string>} `success` or `failure`
 */
async function runSuite(config) {
  if (config.install) {
    await runCommandLine(config.installCommand, [], {cwd: config.cwd});
  }

  try {
    // Both reporters: the human one keeps the job log readable while the JSON
    // one puts the numbers in a file.
    await runCommandLine(config.testCommand, testArgs(config), {cwd: config.cwd});
    return 'success';
  } catch (thrown) {
    console.log(`The test command exited with code ${thrown.exitCode ?? '?'}; reporting what it wrote.`);
    return 'failure';
  }
}

/**
 * Publishes the action's outputs.
 *
 * @param {{ outcome: string, results: object|null, resultsPath: string }} result What the run produced
 * @return {Promise<void>}
 */
async function publish({outcome, results, resultsPath}) {
  const counts = results ? summarize(results) : {passed: 0, failed: 0, total: 0, skipped: 0, files: 0};
  await setOutput('outcome', outcome);
  await setOutput('tests-passed', counts.passed);
  await setOutput('tests-failed', counts.failed);
  await setOutput('tests-total', counts.total);
  await setOutput('tests-skipped', counts.skipped);
  await setOutput('files', counts.files);
  await setOutput('results-path', resultsPath);
}

try {
  await main();
} catch (thrown) {
  error(failureMessage(thrown));
  await setOutput('outcome', 'failed');
  process.exitCode = 1;
}
