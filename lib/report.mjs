import {failedAssertions, failureReason, renderCounts, runPassed, summarize} from './results.mjs';

/**
 * What a reader is told: a headline in the pull request comment, the detail in
 * the job summary.
 *
 * The split is deliberate. Failure messages are long and were written for a
 * terminal; a comment full of them is a comment nobody reads, and a comment
 * with no failures named is one nobody can act on. So the comment lists the
 * failed tests by name, capped, and the summary carries their messages.
 *
 * A run can also fail with nothing to name, when the command failed outside the
 * tests. The report carries no trace of that, so both say so and name the log.
 */

/**
 * The comment section: one line when green, a bounded failure list when not.
 *
 * @param {object} results Aggregated results
 * @param {{ label: string, maxListed: number, outcome?: string, cwd?: string }} options How the check is named, how much it lists, and the test command's outcome
 * @return {string} Markdown for the comment section
 */
export function renderComment(results, options) {
  const {label, maxListed, outcome, cwd} = options;
  const counts = renderCounts(results);

  if (runPassed(results, outcome)) {
    return `:white_check_mark: **${label} passed**: ${counts}`;
  }

  const failures = failedAssertions(results, cwd);
  if (failures.length === 0) {
    return [`:x: **${label} failed**: ${failureReason(results)} · ${counts}`, '', nothingToName(results, label)].join('\n');
  }

  const listed = failures.slice(0, maxListed);
  const lines = [`:x: **${label} failed**: ${counts}`, ''];
  for (const failure of listed) {
    lines.push(`- \`${failure.suite}\` — ${failure.name}`);
  }
  if (failures.length > listed.length) {
    lines.push(`- …and ${failures.length - listed.length} more`);
  }
  lines.push('', `Failure detail is in the "${label}" job log and its step summary.`);
  return lines.join('\n');
}

/**
 * The job summary: the same headline plus each failure's message, which is too
 * long and was too ANSI-coloured for the comment.
 *
 * @param {object} results Aggregated results
 * @param {{ label: string, outcome?: string, cwd?: string }} options How the check is named, and the test command's outcome
 * @return {string} Markdown for the step summary
 */
export function renderSummary(results, options) {
  const {label, outcome, cwd} = options;
  const counts = renderCounts(results);

  if (runPassed(results, outcome)) {
    return `## :white_check_mark: ${label} passed (${counts})`;
  }

  const failures = failedAssertions(results, cwd);
  const lines = [`## :x: ${label} failed (${counts})`];
  if (failures.length === 0) {
    lines.push('', nothingToName(results, label));
  }
  for (const failure of failures) {
    lines.push('', `### \`${failure.suite}\` — ${failure.name}`, '', '```', failure.message, '```');
  }
  return lines.join('\n');
}

/**
 * What to say about a failed run in which no test and no file failed.
 *
 * A report with no files in it is either a pattern that matched none or a run
 * that stopped before its first file, as a global setup that throws does. The
 * report is the same for both, so the message names both.
 *
 * @param {object} results Aggregated results
 * @param {string} label How the check is named
 * @return {string} Markdown naming the likely causes and where to look
 */
function nothingToName(results, label) {
  if (summarize(results).files === 0) {
    return 'No test file ran. Either the test command and its file patterns matched none, or the run stopped before ' +
      `the first one, as an error in a global setup does — check the "${label}" job log.`;
  }
  return 'No test failed, but the test command did. An unhandled error or a missed coverage threshold does this — ' +
    `check the "${label}" job log.`;
}

/**
 * The comment section for a run that produced no results file at all.
 *
 * That is a configuration or module-resolution failure rather than a test
 * failure, so there are no numbers to report and the only useful thing to say
 * is where to look.
 *
 * @param {{ label: string, outcome: string, path: string }} context How the check is named, what the run's own outcome was, and where the file was expected
 * @return {string} Markdown for the comment section
 */
export function renderMissingResults({label, outcome, path}) {
  return [
    `:x: **${label}**: produced no results file` +
    (outcome === 'success' ? '.' : ` (test step outcome: \`${outcome}\`).`),
    '',
    `Nothing was written to \`${path}\`, so the run stopped before it could report — check the "${label}" job log.`
  ].join('\n');
}
