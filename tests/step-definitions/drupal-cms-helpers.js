'use strict';

// Shared helpers of this pack.
//
// Not a step file: it registers no step definitions and no hooks. It holds
// what the step files of this pack share on top of webship-js's helpers and
// the core pack's (`@webship-js/drupal-core-steps`): the wait lengths, the
// friendly failure, a click with a hint, a wait that fails with what the
// page shows, and the texts of a region for a failure message.
//
// Every wait length comes from the configuration, never from a literal:
//
//   - `waitBudget(world, 'lookup' | 'step' | 'page')` (webship-js): an
//     element about to be acted on, what a step waits to see, a page to load
//     (`worldParameters.timeouts`, `WEBSHIP_WAIT_LOOKUP` / `_STEP` / `_PAGE`);
//   - `budget(world)` (core pack): how long a page gets to settle after a
//     navigation (`worldParameters.minWaitTime.page`);
//   - `editorWait(world)`: how long the page builder's editor, a heavy React
//     application, gets to boot and to publish (`worldParameters.editorWait`,
//     `DRUPAL_EDITOR_WAIT`). The steps that wait for it run with
//     `OWN_LENGTH`, bounded by `withinTimeLimit` (`inEditorTime`), so the
//     wait may pass webship-js's 45 s step timeout and still end with this
//     pack's own message.

const {
  waitBudget,
  withinTimeLimit,
  clickLocator,
  isTimeout,
  excerpt,
} = require('webship-js/tests/step-definitions/webship');
const { fail } = require('@webship-js/drupal-core-steps/tests/step-definitions/drupal-helpers');

// The default of `worldParameters.editorWait`, in milliseconds: the page
// builder's editor boots in a few seconds on a warm site and in about a minute
// on a cold one in CI.
const EDITOR_WAIT_DEFAULT = 90000;

/**
 * How long the page builder's editor gets to boot, publish or upload:
 * `DRUPAL_EDITOR_WAIT`, then `worldParameters.editorWait`, then 90 seconds.
 *
 * @param {object} world
 * @returns {number} Milliseconds.
 */
function editorWait(world) {
  const fromEnv = Number(process.env.DRUPAL_EDITOR_WAIT);
  if (fromEnv > 0) return fromEnv;
  const fromConfig = world && world.parameters ? Number(world.parameters.editorWait) : NaN;
  return fromConfig > 0 ? fromConfig : EDITOR_WAIT_DEFAULT;
}

/**
 * Run the work of a page builder step that takes `OWN_LENGTH`, bounded by the
 * editor's wait (`editorWait`) and webship-js's margin, so a page that stopped
 * answering ends the step with a plain failure.
 *
 * @param {object} world
 * @param {string} what - The step's work, for the failure ("Opening the page builder").
 * @param {Function} work
 * @returns {Promise<*>}
 */
function inEditorTime(world, what, work) {
  return withinTimeLimit(editorWait(world), what, work);
}

/**
 * The World a shared helper works with. The helpers this pack exports took
 * the Page before 2.3.0; a Page is still accepted, with the default lengths.
 *
 * @param {object} worldOrPage
 * @returns {object} A World, or `{ page, parameters }`.
 */
function scopeOf(worldOrPage) {
  if (worldOrPage && worldOrPage.page && typeof worldOrPage.page.url === 'function') return worldOrPage;
  return { page: worldOrPage, parameters: {} };
}

/**
 * Escape a text for use inside a regular expression.
 *
 * @param {string} text
 * @returns {string}
 */
function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A pattern that matches an element whose whole text is the given label,
 * white space collapsed.
 *
 * @param {string} label
 * @returns {RegExp}
 */
function exactText(label) {
  return new RegExp(`^\\s*${escapeRegex(String(label).trim()).replace(/\s+/g, '\\s+')}\\s*$`);
}

/**
 * White space collapsed and trimmed.
 *
 * @param {string} text
 * @returns {string}
 */
function collapse(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

/**
 * The texts the elements of a locator show now, white space collapsed, for
 * the `Found:` line of a failure. It does not wait: it reads what is on the
 * page when the step has already waited and is about to fail.
 *
 * @param {import('playwright').Locator} locator
 * @returns {Promise<string[]>}
 */
async function readTexts(locator) {
  const texts = await locator.allInnerTexts().catch(() => []);
  return texts.map(collapse).filter(Boolean);
}

/**
 * The text a region shows now, cut for a message ("nothing" when empty).
 *
 * @param {import('playwright').Locator} locator
 * @returns {Promise<string>}
 */
async function regionText(locator) {
  const text = (await readTexts(locator)).join(' ');
  return text ? `"${excerpt(text, 300)}"` : 'nothing';
}

/**
 * Click a located control through webship-js's `clickLocator`: one visible
 * match, Playwright's actionability, the lookup length, and a failure that
 * says why the click could not happen, with the hint of the step.
 *
 * @param {object} world
 * @param {import('playwright').Locator} locator
 * @param {string} name - How a person names the control.
 * @param {{hint?: string, button?: string, timeout?: number}} [options]
 * @returns {Promise<void>}
 */
async function press(world, locator, name, options) {
  const o = options || {};
  await clickLocator(world.page, locator, name, { world, hint: o.hint, button: o.button, timeout: o.timeout });
}

/**
 * Wait for a locator to reach a state, and fail like the pack fails when it
 * does not: the message, what the page shows (`Found:`), the page and a hint.
 * A failure that is not a timeout (the page closed) is put in plain words.
 *
 * @param {object} world
 * @param {import('playwright').Locator} locator
 * @param {'attached'|'detached'|'visible'|'hidden'} state
 * @param {number} timeout - A configured length (waitBudget, editorWait).
 * @param {{message: string, hint: string, found?: (string|Function)}} failure
 *   `found` may be a function that reads what the page shows instead.
 * @returns {Promise<void>}
 */
async function waitOrFail(world, locator, state, timeout, failure) {
  try {
    await locator.waitFor({ state, timeout });
  } catch (error) {
    if (!isTimeout(error)) throw fail(world, { message: failure.message, cause: error, hint: failure.hint });
    const found = typeof failure.found === 'function' ? await failure.found() : failure.found;
    throw fail(world, { message: failure.message, cause: found, hint: failure.hint });
  }
}

module.exports = {
  EDITOR_WAIT_DEFAULT,
  editorWait,
  inEditorTime,
  scopeOf,
  escapeRegex,
  exactText,
  collapse,
  readTexts,
  regionText,
  press,
  waitOrFail,
  waitBudget,
  fail,
};
