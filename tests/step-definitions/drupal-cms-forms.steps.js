'use strict';

// The forms of Drupal CMS (the Forms recipe: Webform, with ALTCHA and
// Honeypot as spam protection).
//
// The recipe adds the "Contact" form at `/form/contact-form`. A visitor fills
// it with webship-js's field steps, passes the "I'm not a robot" check, and
// submits; the site answers with a confirmation. The administrator finds the
// submission under the form's results. The steps here are the parts no
// generic step covers: the spam protection, the confirmation, the results.

const { When, Then } = require('@cucumber/cucumber');
const {
  waitForPageLoad,
  waitBudget,
  waitOut,
  ifShown,
  setChecked,
  isTimeout,
} = require('webship-js/tests/step-definitions/webship');
const {
  budget,
  navigate,
  fail,
} = require('@webship-js/drupal-core-steps/tests/step-definitions/drupal-helpers');
const { escapeRegex, readTexts, regionText, press, waitOrFail } = require('./drupal-cms-helpers');

const FORMS = {
  webform: 'form.webform-submission-form',
  confirmation: '.webform-confirmation',
  altcha: 'altcha-widget',
};

/**
 * The row of a form on the Webforms overview (`/admin/structure/webform`),
 * by the form's title.
 *
 * @param {object} world
 * @param {string} title
 * @returns {Promise<import('playwright').Locator>}
 */
async function webformRow(world, title) {
  await navigate(world, '/admin/structure/webform');
  const link = world.page.locator('td a').filter({ hasText: new RegExp(`^\\s*${escapeRegex(title.trim())}\\s*$`) });
  const row = world.page.locator('table tbody tr').filter({ has: link }).first();
  await waitOrFail(world, row, 'visible', waitBudget(world, 'step'), {
    message: `The Webforms overview lists no "${title}" form.`,
    found: async () => `the overview lists: ${(await readTexts(world.page.locator('table tbody tr td:nth-child(2)'))).join(', ') || 'nothing'}`,
    hint: 'log in first as a user who may administer webforms, Given I am a logged in user with the "admin" user; the Forms recipe must be applied.',
  });
  return row;
}

/**
 * Pass the spam protection of the form on screen, the way a visitor does:
 * tick the "I'm not a robot" box of the ALTCHA widget and wait until it
 * reports "verified". The browser solves a proof of work against the site;
 * no outside service is called. It needs the HTTPS address of the site,
 * because browsers offer the Web Crypto API only in a secure context. The
 * step then waits out the minimum time Honeypot wants between the page load
 * and the submission (`worldParameters.formTimeLimit` in seconds, 5 on
 * Drupal CMS, 0 for a site without Honeypot's time limit): the one delay the
 * site itself requires. A form without the widget only gets the time limit.
 *
 * Example #1: When I pass the spam protection of the form
 * Example #2: And I pass the spam protection of the form
 * Example #3: When we pass the spam protection of the form
 * Example #4: And we pass the spam protection of the form
 * Example #5: Given I pass the spam protection of the form
 *
 */
When(/^(?:I |we )*pass the spam protection of the form$/, async function () {
  const widget = this.page.locator(FORMS.altcha).first();
  const verified = widget.locator('.altcha[data-state="verified"]');
  await ifShown(widget.locator('input[type="checkbox"]').first(), this, async (box) => {
    // The proof of work needs the Web Crypto API, which a browser offers only
    // in a secure context (HTTPS, or localhost).
    if (!(await this.page.evaluate(() => window.isSecureContext && Boolean(window.crypto && window.crypto.subtle)))) {
      throw fail(this, {
        message: 'The "I\'m not a robot" check of the form cannot run on this address.',
        cause: 'the page is not a secure context, so the browser has no Web Crypto API for the proof of work',
        hint: 'run the suite against the HTTPS address of the site (LAUNCH_URL=https://...).',
      });
    }
    // The widget is shown: it is verified already, or it waits for the tick.
    if (!(await verified.count())) await press(this, box, 'I\'m not a robot');
    await waitOrFail(this, verified, 'attached', waitBudget(this, 'page'), {
      message: 'The "I\'m not a robot" check of the form did not reach "verified".',
      found: async () => `the widget is "${await widget.locator('.altcha').getAttribute('data-state')}"`,
      hint: 'the widget fetches its challenge from the site (/altcha/v1/challenge); check that the request is answered.',
    });
  });
  const configured = this.parameters ? this.parameters.formTimeLimit : undefined;
  const limit = configured !== undefined && configured !== null && configured !== '' && Number.isFinite(Number(configured)) ? Number(configured) : 5;
  if (limit <= 0) return;
  // Honeypot compares whole seconds on the server: the page must be older
  // than the limit by one more second. Only the time still missing is waited.
  const age = await this.page.evaluate(() => performance.now());
  const missing = Math.ceil((limit + 1) * 1000 - age);
  if (missing > 0) await waitOut(this, missing, 'the form time limit (worldParameters.formTimeLimit)');
});

/**
 * Assert the confirmation a webform shows after a submission is, or is not,
 * on screen, optionally with its text.
 *
 * Example #1: Then I should see the form confirmation
 * Example #2: And I should see the form confirmation "Thanks for contacting us!"
 * Example #3: Then I should not see the form confirmation
 * Example #4: And we should see the form confirmation "We have received your message"
 * Example #5: Then we should not see the form confirmation "Thanks"
 *
 */
Then(/^(?:I |we )*should( not)* see the form confirmation(?: "([^"]*)")?$/, async function (notCase, text) {
  let confirmation = this.page.locator(FORMS.confirmation);
  if (text !== undefined && text !== null) confirmation = confirmation.filter({ hasText: text });
  await waitOrFail(this, confirmation.first(), notCase ? 'hidden' : 'visible', waitBudget(this, 'page'), {
    message: notCase
      ? 'The form confirmation is on screen, which was not expected.'
      : `The form confirmation${text ? ` "${text}"` : ''} is not on screen.`,
    found: async () => {
      const shown = await readTexts(this.page.locator(FORMS.confirmation).first());
      if (shown.length) return `the confirmation reads "${shown.join(' ')}"`;
      const messages = await readTexts(this.page.locator('[data-drupal-messages], .messages').first());
      return messages.length ? `the page says "${messages.join(' ')}"` : 'no confirmation';
    },
    hint: 'a submission sent too fast or without the spam protection is refused: When I pass the spam protection of the form, before the submit.',
  });
});

/**
 * Assert how many submissions a webform has, by the form's title, as the
 * Webforms overview (`/admin/structure/webform`) counts them in its
 * "Results" column. Needs a user who may administer webforms.
 *
 * Example #1: Then the "Contact" form should have 1 submission
 * Example #2: And the "Contact" form should have 0 submissions
 * Example #3: Then the "Contact" form should have at least 1 submission
 * Example #4: And the "Newsletter" form should have 3 submissions
 * Example #5: Then the "Feedback" form should have at least 2 submissions
 *
 */
Then(/^the "([^"]*)" form should have (at least )?(\d+) submissions?$/, async function (title, atLeast, expected) {
  const row = await webformRow(this, title);
  // Every header cell counts, the empty ones too, so the index is the column's.
  const head = (await this.page.locator('table thead').first().locator('th').allInnerTexts()).map((h) => h.trim());
  const column = head.findIndex((h) => /^Results/i.test(h));
  const cell = column >= 0 ? row.locator('td').nth(column) : row.locator('a[href*="/results/submissions"]').first();
  const count = parseInt(((await cell.innerText({ timeout: waitBudget(this, 'lookup') })).match(/\d+/) || ['0'])[0], 10);
  const want = parseInt(expected, 10);
  if (atLeast ? count >= want : count === want) return;
  throw fail(this, {
    message: `Expected the "${title}" form to have ${atLeast ? 'at least ' : ''}${want} submission(s).`,
    cause: `the Webforms overview counts ${count}`,
    hint: count > want ? `clear them first: When I clear the submissions of the "${title}" form` : 'a submission the spam protection refused is not counted.',
  });
});

/**
 * Clear every submission of a webform, by the form's title, through the
 * form's "Results, Clear" page and its confirmation. Keeps a suite that
 * submits a form from filling the site.
 *
 * Example #1: When I clear the submissions of the "Contact" form
 * Example #2: And I clear the submissions of the "Contact" form
 * Example #3: When we clear the submissions of the "Newsletter" form
 * Example #4: And we clear the submissions of the "Feedback" form
 * Example #5: Then I clear the submissions of the "Contact" form
 *
 */
When(/^(?:I |we )*clear the submissions of the "([^"]*)" form$/, async function (title) {
  const row = await webformRow(this, title);
  const results = await row.locator('a[href*="/results/submissions"]').first().getAttribute('href', { timeout: waitBudget(this, 'lookup') });
  await navigate(this, results.replace(/\/results\/submissions.*$/, '/results/clear'));
  const confirm = this.page.locator('form#webform-results-clear input[name="confirm"], form.webform-results-clear-form input[name="confirm"]').first();
  await waitOrFail(this, confirm, 'visible', waitBudget(this, 'step'), {
    message: `The "Clear" page of the "${title}" form did not open.`,
    found: async () => `the page shows ${await regionText(this.page.locator('h1').first())}`,
    hint: 'a user who may not delete submissions gets no "Clear" page.',
  });
  await setChecked(confirm, true, { timeout: waitBudget(this, 'lookup') });
  await press(this, this.page.locator('[data-drupal-selector="gin-sticky-edit-submit"], form#webform-results-clear #edit-submit').first(), 'Clear');
  try {
    await this.page.waitForURL((url) => !/\/results\/clear/.test(url.pathname), { timeout: waitBudget(this, 'page') });
  } catch (error) {
    if (!isTimeout(error)) throw fail(this, { message: `Could not clear the submissions of the "${title}" form.`, cause: error, hint: 'the page closed during the confirmation.' });
    throw fail(this, {
      message: `The submissions of the "${title}" form were not cleared.`,
      cause: `the page says ${await regionText(this.page.locator('[data-drupal-messages], .messages').first())}`,
      hint: 'the confirmation needs its box ticked.',
    });
  }
  await waitForPageLoad(this.page, budget(this));
});

module.exports = { FORMS };
