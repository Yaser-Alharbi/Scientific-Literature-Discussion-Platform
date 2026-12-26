// Lint ratchet: fails on any lint finding that is not already recorded in lint-baseline.json.
// Usage: node scripts/lint-baseline.mjs [--update]
// --update rewrites the baseline, but only to lower it; it refuses to raise any per-rule total.

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baselinePath = path.join(root, 'lint-baseline.json');
const update = process.argv.includes('--update');

function runLint() {
  const oxlintBin = path.join(root, 'node_modules', 'oxlint', 'bin', 'oxlint');
  // oxlint exits non-zero while baseline errors exist, so only the report matters.
  const { stdout, stderr } = spawnSync(
    process.execPath,
    [oxlintBin, '--disable-nested-config', '-f', 'json', 'src'],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  let report;
  try {
    report = JSON.parse(stdout);
  } catch {
    throw new Error(`oxlint produced no report\n${stdout ?? ''}${stderr ?? ''}`);
  }
  if (!report.number_of_files) throw new Error('oxlint checked no files');
  return report;
}

// .oxlintrc.json ignores eslint-disable comments, but oxlint has no option to ignore its own.
function filesWithDisableComments() {
  return readdirSync(path.join(root, 'src'), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.[cm]?[jt]sx?$/.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => readFileSync(file, 'utf8').includes('oxlint-disable'))
    .map((file) => path.relative(root, file).split(path.sep).join('/'));
}

// { "src/a.ts": { "rule-id": count } }, with paths relative to frontend/ and '/' separators
function collect(report) {
  const found = {};
  const fatal = [];
  for (const { code, filename, labels, message } of report.diagnostics) {
    const rel = filename.split(path.sep).join('/');
    if (!code) {
      fatal.push(`${rel}:${labels[0]?.span.line}: ${message}`);
      continue;
    }
    // "typescript(no-explicit-any)" -> "typescript/no-explicit-any"
    const rule = code.replace(/^(.+)\((.+)\)$/, '$1/$2');
    found[rel] ??= {};
    found[rel][rule] = (found[rel][rule] ?? 0) + 1;
  }
  return { found, fatal };
}

function ruleTotals(counts) {
  const totals = {};
  for (const rules of Object.values(counts)) {
    for (const [rule, n] of Object.entries(rules)) totals[rule] = (totals[rule] ?? 0) + n;
  }
  return totals;
}

function sortedCopy(counts) {
  const sorted = {};
  for (const file of Object.keys(counts).sort()) {
    sorted[file] = Object.fromEntries(Object.entries(counts[file]).sort(([a], [b]) => a.localeCompare(b)));
  }
  return sorted;
}

const disabled = filesWithDisableComments();
if (disabled.length) {
  console.error('oxlint-disable comments are not allowed; they would hide findings from the baseline:');
  for (const file of disabled) console.error(`  ${file}`);
  process.exit(1);
}

let report;
try {
  report = runLint();
} catch (error) {
  console.error(`lint failed to run: ${error.message}`);
  process.exit(1);
}

const { found, fatal } = collect(report);
if (fatal.length) {
  console.error('Lint reported errors without a rule (parse errors); these cannot be baselined:');
  for (const line of fatal) console.error(`  ${line}`);
  process.exit(1);
}

const baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, 'utf8')) : null;

if (update) {
  if (baseline) {
    const before = ruleTotals(baseline);
    const raised = Object.entries(ruleTotals(found)).filter(([rule, n]) => n > (before[rule] ?? 0));
    if (raised.length) {
      console.error('Refusing to update: the baseline may only go down. Raised: ' +
        raised.map(([rule, n]) => `${rule} ${before[rule] ?? 0} -> ${n}`).join(', '));
      process.exit(1);
    }
  }
  writeFileSync(baselinePath, JSON.stringify(sortedCopy(found), null, 2) + '\n');
  const totals = ruleTotals(found);
  console.log(`Baseline written: ${Object.values(totals).reduce((a, b) => a + b, 0)} findings`);
  process.exit(0);
}

if (!baseline) {
  console.error('lint-baseline.json is missing; run `node scripts/lint-baseline.mjs --update`');
  process.exit(1);
}

const regressions = [];
const improvements = [];
for (const file of new Set([...Object.keys(found), ...Object.keys(baseline)])) {
  for (const rule of new Set([...Object.keys(found[file] ?? {}), ...Object.keys(baseline[file] ?? {})])) {
    const now = found[file]?.[rule] ?? 0;
    const was = baseline[file]?.[rule] ?? 0;
    if (now > was) regressions.push(`${file}  ${rule}  ${was} -> ${now}`);
    else if (now < was) improvements.push(`${file}  ${rule}  ${was} -> ${now}`);
  }
}

if (improvements.length) {
  console.log('Improved since the baseline (run with --update to lock it in):');
  for (const line of improvements) console.log(`  ${line}`);
}
if (regressions.length) {
  console.error('New lint findings beyond the baseline:');
  for (const line of regressions) console.error(`  ${line}`);
  process.exit(1);
}
console.log('Lint matches the baseline: no new findings.');
