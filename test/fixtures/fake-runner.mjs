/**
 * Stands in for Vitest: writes one of the report fixtures where `--outputFile`
 * says and exits with the code it was given, so a test can pair any report with
 * any outcome.
 *
 * Usage: node fake-runner.mjs <fixture> <exit code> [reporting flags]
 */
import {copyFileSync} from 'node:fs';

const [fixture, exitCode, ...flags] = process.argv.slice(2);
const outputFile = flags.find((flag) => flag.startsWith('--outputFile=')).slice('--outputFile='.length);
copyFileSync(new URL(`${fixture}.json`, import.meta.url), outputFile);
process.exitCode = Number(exitCode);
