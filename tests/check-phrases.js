#!/usr/bin/env node
'use strict';

// Checks the step phrases against the last release, without a browser:
//
//   1. every example and every feature step of the release recorded in
//      tests/phrases/released.json still resolves to exactly one definition
//      (this pack's steps, the deprecated aliases of
//      tests/step-definitions/drupal-cms-deprecated.js, the core pack and
//      webship-js), so a rename never breaks a project's features;
//   2. every renamed step of the deprecation table exists as written, and its
//      old phrase has the same number of capture groups;
//   3. no phrase of this pack (pattern, example, feature step) names a
//      platform, a module or a theme outside its quoted values.
//
// Usage: node tests/check-phrases.js                 (npm run test:phrases)
//        node tests/check-phrases.js --write <dir> <version>
//          records the phrases of the step files and features under <dir>
//          (a checkout of a release) as the baseline.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const BASELINE = path.join(ROOT, 'tests', 'phrases', 'released.json');
const PACK_DIR = path.join(ROOT, 'tests', 'step-definitions');
const FEATURES_DIR = path.join(ROOT, 'tests', 'features');
const SHARED_DIRS = [
  path.join(ROOT, 'node_modules', '@webship-js', 'drupal-core-steps', 'tests', 'step-definitions'),
  path.join(ROOT, 'node_modules', 'webship-js', 'tests', 'step-definitions'),
];
// Names a phrase must not carry outside its quoted values (the steps
// standard): the platform, the modules and the themes the steps drive.
const PLATFORM_WORDS = /\b(Drupal|Canvas|Klaro|Gin|Claro|Olivero|Mercury|Webform|ALTCHA|Honeypot|Scheduler|Project Browser|Autosave)\b/;

function cucumberExpressionToRegex(expression) {
  let s = expression.replace(/[.*+?^$|[\]\\]/g, '\\$&');
  s = s.replace(/\(([^)]*)\)/g, '(?:$1)?');
  s = s.replace(/\b(\w+(?:\/\w+)+)\b/g, (m) => '(?:' + m.split('/').join('|') + ')');
  s = s.replace(/\{string\}/g, '(?:"[^"]*"|\'[^\']*\')');
  s = s.replace(/\{int\}/g, '-?\\d+');
  s = s.replace(/\{float\}/g, '-?\\d*\\.?\\d+');
  s = s.replace(/\{word\}/g, '[^\\s]+');
  s = s.replace(/\{\}/g, '.*');
  return new RegExp('^' + s + '$');
}

function extractDefinitions(source, file) {
  const definitions = [];
  const re = /(?:^|\n)[ \t]*(Given|When|Then|defineStep)\(\s*(?:\/((?:\\\/|[^/\n])+)\/([a-z]*)|'((?:\\'|[^'\n])*)'|"((?:\\"|[^"\n])*)"|`([^`\n]*)`)/g;
  let m;
  while ((m = re.exec(source))) {
    const index = m.index + (m[0].startsWith('\n') ? 1 : 0);
    const line = source.slice(0, index).split('\n').length;
    let regex = null;
    let text;
    if (m[2] !== undefined) {
      text = m[2];
      try { regex = new RegExp(m[2], m[3]); } catch (e) { regex = null; }
    } else {
      text = m[4] !== undefined ? m[4] : (m[5] !== undefined ? m[5] : m[6]);
      try { regex = cucumberExpressionToRegex(text); } catch (e) { regex = null; }
    }
    const before = source.slice(0, index);
    const docEnd = before.lastIndexOf('*/');
    const examples = [];
    if (docEnd !== -1 && /^\s*$/.test(before.slice(docEnd + 2))) {
      const docStart = before.lastIndexOf('/**', docEnd);
      if (docStart !== -1) {
        for (const l of before.slice(docStart, docEnd + 2).split('\n')) {
          const em = l.match(/Example\s*#?\d*\s*:\s*(.*)$/);
          if (em) examples.push(em[1].trim());
        }
      }
    }
    definitions.push({ file, line, text, regex, examples });
  }
  return definitions;
}

function loadDir(dir, label) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort()
    .reduce((all, f) => all.concat(extractDefinitions(fs.readFileSync(path.join(dir, f), 'utf8'), label + f)), []);
}

function featureSteps(dir) {
  const steps = [];
  if (!fs.existsSync(dir)) return steps;
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.feature')).sort()) {
    fs.readFileSync(path.join(dir, f), 'utf8').split('\n').forEach((l, i) => {
      const m = l.match(/^\s*(Given|When|Then|And|But|\*)\s+(.*)$/);
      if (m) steps.push({ where: `${f}:${i + 1}`, body: m[2].trim() });
    });
  }
  return steps;
}

function stripKeyword(s) {
  return s.replace(/^(Given|When|Then|And|But|\*)\s+/, '').trim();
}

function outsideQuotes(s) {
  return s.replace(/"[^"]*"/g, '""');
}

function groups(regex) {
  return new RegExp(`${regex.source}|`).exec('').length - 1;
}

// --write <dir> <version>: record a release's phrases.
if (process.argv[2] === '--write') {
  const dir = path.resolve(process.argv[3] || ROOT);
  const version = process.argv[4] || require(path.join(dir, 'package.json')).version;
  const defs = loadDir(path.join(dir, 'tests', 'step-definitions'), '');
  const baseline = {
    version,
    note: 'The step phrases of this release; tests/check-phrases.js proves each one still resolves to exactly one definition.',
    steps: defs.map((d) => ({ file: d.file, pattern: d.text, examples: d.examples })),
    features: featureSteps(path.join(dir, 'tests', 'features')).map((s) => s.body),
  };
  fs.mkdirSync(path.dirname(BASELINE), { recursive: true });
  fs.writeFileSync(BASELINE, `${JSON.stringify(baseline, null, 2)}\n`);
  console.log(`Recorded ${baseline.steps.length} step patterns and ${baseline.features.length} feature steps of ${version} in ${path.relative(ROOT, BASELINE)}.`);
  process.exit(0);
}

const { RENAMED, UNTIL } = require(path.join(PACK_DIR, 'drupal-cms-deprecated.js'));
const packDefs = loadDir(PACK_DIR, '');
const aliasDefs = RENAMED.map((r, i) => ({ file: 'drupal-cms-deprecated.js', line: `RENAMED[${i}]`, text: r.old.source, regex: r.old, examples: [] }));
const sharedDefs = SHARED_DIRS.reduce((all, dir) => all.concat(loadDir(dir, `${path.basename(path.dirname(path.dirname(dir)))}/`)), []);
const allDefs = packDefs.concat(aliasDefs, sharedDefs).filter((d) => d.regex);
const problems = [];

// 1. The phrases of the last release.
if (!fs.existsSync(BASELINE)) {
  console.error(`No baseline at ${path.relative(ROOT, BASELINE)}: record one with node tests/check-phrases.js --write <release checkout> <version>.`);
  process.exit(1);
}
const baseline = JSON.parse(fs.readFileSync(BASELINE, 'utf8'));
const released = [];
for (const step of baseline.steps) for (const example of step.examples) released.push({ where: `${baseline.version} ${step.file} /${step.pattern}/`, body: stripKeyword(example) });
for (const body of baseline.features) released.push({ where: `${baseline.version} feature step`, body });
for (const r of released) {
  const hits = allDefs.filter((d) => d.regex.test(r.body));
  if (!hits.length) problems.push(`${r.where}  no longer resolves: "${r.body}"`);
  else if (hits.length > 1) problems.push(`${r.where}  now ambiguous (${hits.map((h) => `${h.file}:${h.line}`).join(' | ')}): "${r.body}"`);
}

// 2. The deprecation table.
const sources = new Set(packDefs.map((d) => d.text));
RENAMED.forEach((r, i) => {
  if (!sources.has(r.now.source)) problems.push(`drupal-cms-deprecated.js RENAMED[${i}]  no step is written /${r.now.source}/`);
  if (groups(r.now) !== groups(r.old)) problems.push(`drupal-cms-deprecated.js RENAMED[${i}]  /${r.old.source}/ has ${groups(r.old)} capture groups, the step has ${groups(r.now)}`);
  const use = stripKeyword(r.use.replace(/:$/, ':'));
  if (!r.now.test(use)) problems.push(`drupal-cms-deprecated.js RENAMED[${i}]  the advice "${r.use}" does not match the step`);
});

// 3. No platform names in the pack's own phrases.
for (const d of packDefs) {
  const word = outsideQuotes(d.text).replace(/\\./g, ' ').match(PLATFORM_WORDS);
  if (word) problems.push(`${d.file}:${d.line}  the pattern names "${word[1]}": /${d.text}/`);
  for (const e of d.examples) {
    const w = outsideQuotes(e).match(PLATFORM_WORDS);
    if (w) problems.push(`${d.file}:${d.line}  an example names "${w[1]}": "${e}"`);
  }
}
for (const s of featureSteps(FEATURES_DIR)) {
  const w = outsideQuotes(s.body).match(PLATFORM_WORDS);
  if (w) problems.push(`${s.where}  the step names "${w[1]}": "${s.body}"`);
}

console.log(`${released.length} phrases of ${baseline.version} and ${RENAMED.length} renamed steps (aliases until ${UNTIL}) checked against ${allDefs.length} definitions.`);
if (problems.length) {
  console.error(`\n${problems.length} problem(s):`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`Every phrase of ${baseline.version} resolves to exactly one definition; no phrase of the pack names a platform.`);
