'use strict';

// Editorial tools of Drupal CMS: scheduling (the Scheduler module), the
// editorial workflow (core's Workflows and Content Moderation, set up by the
// base recipe as the "Basic" workflow) and redirects (the Redirect module).
//
// The moderation state of a content item, and changing it, are core pack
// steps (`the content moderation state should be "Draft"`, `I change the
// moderation state to "Published"`); the steps here add what Drupal CMS
// brings on top.

const { When, Then } = require('@cucumber/cucumber');
const {
  waitForPageLoad,
  waitBudget,
  fillLocator,
  isTimeout,
} = require('webship-js/tests/step-definitions/webship');
const {
  joinUrl,
  budget,
  navigate,
  fail,
} = require('@webship-js/drupal-core-steps/tests/step-definitions/drupal-helpers');
const { escapeRegex, readTexts, regionText, press, waitOrFail } = require('./drupal-cms-helpers');

const SUBMIT = '[data-drupal-selector="gin-sticky-edit-submit"], #edit-submit:visible';

/**
 * A redirect source as the Redirect module stores and lists it: no leading
 * slash in the form, a leading slash in the listing.
 *
 * @param {string} source
 * @returns {string}
 */
function bareSource(source) {
  return String(source).trim().replace(/^\/+/, '');
}

/**
 * Wait for a form to send the browser away from its own address, and fail
 * with what the form says when it stays.
 *
 * @param {object} world
 * @param {RegExp} formPath - The path of the form.
 * @param {string} message
 * @param {string} hint
 * @returns {Promise<void>}
 */
async function waitToLeave(world, formPath, message, hint) {
  try {
    await world.page.waitForURL((url) => !formPath.test(url.pathname), { timeout: waitBudget(world, 'page') });
  } catch (error) {
    if (!isTimeout(error)) throw fail(world, { message, cause: error, hint: 'the page closed while the form was sent.' });
    const errors = await readTexts(world.page.locator('.messages--error, .form-item--error-message, [data-drupal-messages] [role="alert"]'));
    throw fail(world, { message, cause: errors.length ? `the form says "${errors.join(' ')}"` : 'the form stayed open', hint });
  }
}

// ---------------------------------------------------------------------------
// Scheduling
// ---------------------------------------------------------------------------

/**
 * On a content form, schedule the item to be published, or unpublished, on
 * a date at a time: the step opens "Scheduling options", fills the date and
 * the time, and, on a moderated content type, chooses the state the
 * scheduler moves the item to. The date is `YYYY-MM-DD`, the time `HH:MM`,
 * in the site's time zone. Save the form afterwards. Scheduler publishes
 * when cron runs after that moment.
 *
 * Example #1: When I schedule the content to be published on "2031-01-15" at "09:30"
 * Example #2: And I schedule the content to be unpublished on "2031-02-01" at "18:00"
 * Example #3: When we schedule the content to be published on "2030-12-24" at "08:00"
 * Example #4: And we schedule the content to be unpublished on "2031-06-30" at "23:59"
 * Example #5: Given I schedule the content to be published on "2032-03-01" at "00:05"
 *
 */
When(/^(?:I |we )*schedule the content to be (published|unpublished) on "(\d{4}-\d{2}-\d{2})" at "(\d{2}:\d{2})"$/, async function (action, date, time) {
  const prefix = action === 'published' ? 'publish' : 'unpublish';
  const dateField = this.page.locator(`[name="${prefix}_on[0][value][date]"]`).first();
  await waitOrFail(this, dateField, 'attached', waitBudget(this, 'step'), {
    message: `This form has no "${action === 'published' ? 'Publish on' : 'Unpublish on'}" field.`,
    found: async () => `the page shows ${await regionText(this.page.locator('h1').first())}`,
    hint: 'open the add or edit form of a content type that has scheduling enabled (the Utility page has): Given I am on the add "Utility page" form',
  });
  // The form is on screen (the field is there): open its "Scheduling options" when folded.
  const details = this.page.locator('details').filter({ has: dateField }).last();
  if (await details.count() && !(await details.evaluate((el) => el.open))) {
    await press(this, details.locator('> summary'), 'Scheduling options');
  }
  await waitOrFail(this, dateField, 'visible', waitBudget(this, 'step'), {
    message: `The "${action === 'published' ? 'Publish on' : 'Unpublish on'}" field did not show.`,
    hint: 'the field sits in the "Scheduling options" of the form.',
  });
  await fillLocator(this.page, dateField, date, `${action === 'published' ? 'Publish' : 'Unpublish'} on (date)`);
  await fillLocator(this.page, this.page.locator(`[name="${prefix}_on[0][value][time]"]`).first(), time, `${action === 'published' ? 'Publish' : 'Unpublish'} on (time)`);
  // A moderated content type asks which state the scheduler moves the item to.
  const state = this.page.locator(`select[name="${prefix}_state"]`).first();
  if (await state.count()) {
    const values = await state.locator('option').evaluateAll((options) => options.map((o) => o.value));
    const value = values.includes(action) ? action : values.find((v) => v && v !== '_none');
    if (value) await state.selectOption(value, { timeout: waitBudget(this, 'lookup') });
  }
});

/**
 * Assert the "Scheduled content" listing (`/admin/content/scheduled`) lists,
 * or does not list, a content item by its title. The step opens the listing
 * itself. Needs a user who may view scheduled content.
 *
 * Example #1: Then the scheduled content should list "Spring campaign"
 * Example #2: And the scheduled content should list "Opening hours"
 * Example #3: Then the scheduled content should not list "Spring campaign"
 * Example #4: And the scheduled content should not list "Old news"
 * Example #5: Then the scheduled content should list "Privacy policy"
 *
 */
Then(/^the scheduled content should( not)* list "([^"]*)"$/, async function (notCase, title) {
  await navigate(this, '/admin/content/scheduled');
  await waitOrFail(this, this.page.locator('h1').filter({ hasText: /scheduled/i }).first(), 'visible', waitBudget(this, 'step'), {
    message: 'The scheduled content listing did not open.',
    found: async () => `the page shows ${await regionText(this.page.locator('h1').first())}`,
    hint: 'log in first as a user who may view scheduled content, Given I am a logged in user with the "admin" user; the scheduler module must be installed.',
  });
  const cell = this.page.locator('table tbody td').filter({ hasText: new RegExp(`^\\s*${escapeRegex(title.trim())}\\s*$`) }).first();
  await waitOrFail(this, cell, notCase ? 'detached' : 'visible', waitBudget(this, 'step'), {
    message: notCase ? `The scheduled content lists "${title}", which was not expected.` : `The scheduled content does not list "${title}".`,
    found: async () => `the listing reads: ${(await readTexts(this.page.locator('table tbody tr'))).join(' / ') || 'nothing'}`,
    hint: notCase ? 'an item leaves the listing once it is published or its date is removed.' : 'schedule it first: When I schedule the content to be published on "2031-01-15" at "09:30"',
  });
});

// ---------------------------------------------------------------------------
// The editorial workflow
// ---------------------------------------------------------------------------

/**
 * Assert a workflow has, or does not have, a state or a transition, by the
 * labels its edit page shows (Configuration, Workflow, Workflows). Drupal
 * CMS ships the "Basic" workflow with the states Draft, Published and
 * Unpublished and the transitions Create new draft, Publish and Unpublish.
 * Needs a user who may administer workflows.
 *
 * Example #1: Then the "Basic" workflow should have the "Draft" state
 * Example #2: And the "Basic" workflow should have the "Published" state
 * Example #3: Then the "Basic" workflow should have the "Publish" transition
 * Example #4: And the "Basic" workflow should not have the "Archived" state
 * Example #5: Then the "Basic" workflow should not have the "Archive" transition
 *
 */
Then(/^the "([^"]*)" workflow should( not)* have the "([^"]*)" (state|transition)$/, async function (workflow, notCase, label, kind) {
  await navigate(this, '/admin/config/workflow/workflows');
  const row = this.page.locator('table tbody tr').filter({ has: this.page.locator('td').filter({ hasText: new RegExp(`^\\s*${escapeRegex(workflow.trim())}\\s*$`) }) }).first();
  const edit = row.locator('a[href*="/workflows/manage/"]').first();
  await waitOrFail(this, edit, 'attached', waitBudget(this, 'step'), {
    message: `There is no "${workflow}" workflow.`,
    found: async () => `the workflows are: ${(await readTexts(this.page.locator('table tbody tr td:first-child'))).join(', ') || 'none'}`,
    hint: 'log in first as a user who may administer workflows: Given I am a logged in user with the "admin" user',
  });
  await navigate(this, (await edit.getAttribute('href')).replace(/\?.*$/, ''));
  const container = this.page.locator(kind === 'state' ? '#edit-states-container' : '#edit-transitions-container').first();
  await waitOrFail(this, container, 'attached', waitBudget(this, 'step'), {
    message: `The edit page of the "${workflow}" workflow lists no ${kind}s.`,
    hint: 'a workflow of another type than content moderation lists its states elsewhere.',
  });
  const labels = await readTexts(container.locator('table tbody tr td:first-child'));
  const found = labels.includes(label.trim());
  if (notCase ? !found : found) return;
  throw fail(this, {
    message: notCase ? `The "${workflow}" workflow has the "${label}" ${kind}, which was not expected.` : `The "${workflow}" workflow has no "${label}" ${kind}.`,
    cause: `the ${kind}s are: ${labels.join(', ') || 'none'}`,
    hint: `use the label of the ${kind} as the workflow's edit page shows it.`,
  });
});

// ---------------------------------------------------------------------------
// Redirects
// ---------------------------------------------------------------------------

/**
 * Add a URL redirect through Configuration, Search and metadata, URL
 * redirects (`/admin/config/search/redirect/add`): from a path of the site
 * to another path or an absolute URL, with the default status (301). Needs
 * a user who may administer redirects.
 *
 * Example #1: When I add a redirect from "old-address" to "/home"
 * Example #2: And I add a redirect from "/old-address" to "/privacy-policy"
 * Example #3: When we add a redirect from "summer-2025" to "/campaigns"
 * Example #4: And we add a redirect from "press" to "https://example.com/press"
 * Example #5: Given I add a redirect from "legal" to "/privacy-policy"
 *
 */
When(/^(?:I |we )*add a redirect from "([^"]*)" to "([^"]*)"$/, async function (source, target) {
  await navigate(this, '/admin/config/search/redirect/add');
  const from = this.page.locator('[name="redirect_source[0][path]"]').first();
  await waitOrFail(this, from, 'visible', waitBudget(this, 'step'), {
    message: 'The "Add URL redirect" form did not open.',
    found: async () => `the page shows ${await regionText(this.page.locator('h1').first())}`,
    hint: 'log in first as a user who may administer redirects, Given I am a logged in user with the "admin" user; the redirect module must be installed.',
  });
  await fillLocator(this.page, from, bareSource(source), 'From');
  await fillLocator(this.page, this.page.locator('[name="redirect_redirect[0][uri]"]').first(), target, 'To');
  await press(this, this.page.locator(SUBMIT).first(), 'Save');
  await waitToLeave(this, /\/redirect\/add/, `The redirect from "${source}" to "${target}" was not saved.`,
    `a source that already redirects is refused: When I delete the redirect from "${source}"`);
  await waitForPageLoad(this.page, budget(this));
});

/**
 * Assert a path of the site answers with a redirect to a target, or does
 * not: the path is requested without following redirects, and the
 * `Location` of the answer is compared with the target (a path, or an
 * absolute URL). The request is anonymous, so it sees what a visitor and a
 * search engine see.
 *
 * Example #1: Then the path "/old-address" should redirect to "/home"
 * Example #2: And the path "/summer-2025" should redirect to "/campaigns"
 * Example #3: Then the path "/press" should redirect to "https://example.com/press"
 * Example #4: And the path "/old-address" should not redirect to "/home"
 * Example #5: Then the path "/legal" should not redirect to "/privacy-policy"
 *
 */
Then(/^the path "([^"]*)" should( not)* redirect to "([^"]*)"$/, async function (source, notCase, target) {
  const url = joinUrl(this.launchUrl, source);
  const request = await this.page.context().browser().newContext({ ignoreHTTPSErrors: true });
  let status;
  let location;
  try {
    const response = await request.request.get(url, { maxRedirects: 0, failOnStatusCode: false, timeout: waitBudget(this, 'page') });
    status = response.status();
    location = response.headers().location || '';
  } finally {
    await request.close();
  }
  const normalise = (value) => {
    if (!value) return '';
    try {
      const parsed = new URL(value, this.launchUrl);
      const same = parsed.origin === new URL(this.launchUrl).origin;
      return (same ? '' : parsed.origin) + parsed.pathname.replace(/\/+$/, '') + parsed.search;
    } catch (e) {
      return value;
    }
  };
  const redirects = status >= 300 && status < 400 && normalise(location) === normalise(target);
  if (notCase ? !redirects : redirects) return;
  throw fail(this, {
    message: notCase ? `The path "${source}" redirects to "${target}", which was not expected.` : `The path "${source}" does not redirect to "${target}".`,
    cause: `${url} answered ${status}${location ? ` with Location "${location}"` : ' with no Location header'}`,
    hint: notCase ? `delete it first: When I delete the redirect from "${source}"` : `add it first: When I add a redirect from "${source}" to "${target}"`,
  });
});

/**
 * Delete a URL redirect by its source path, through the redirects listing
 * (`/admin/config/search/redirect`) and the confirmation. Keeps a scenario
 * that adds a redirect repeatable.
 *
 * Example #1: When I delete the redirect from "old-address"
 * Example #2: And I delete the redirect from "/old-address"
 * Example #3: When we delete the redirect from "summer-2025"
 * Example #4: And we delete the redirect from "press"
 * Example #5: Then I delete the redirect from "legal"
 *
 */
When(/^(?:I |we )*delete the redirect from "([^"]*)"$/, async function (source) {
  await navigate(this, '/admin/config/search/redirect');
  const wanted = `/${bareSource(source)}`;
  const row = this.page.locator('table tbody tr').filter({ has: this.page.locator('td').filter({ hasText: new RegExp(`^\\s*${escapeRegex(wanted)}\\s*$`) }) }).first();
  const link = row.locator('a[href*="/redirect/delete/"]').first();
  await waitOrFail(this, link, 'attached', waitBudget(this, 'step'), {
    message: `There is no redirect from "${wanted}" to delete.`,
    found: async () => `the listing reads: ${(await readTexts(this.page.locator('table tbody tr'))).join(' / ') || 'nothing'}`,
    hint: `add it first: When I add a redirect from "${source}" to "/home"`,
  });
  await navigate(this, await link.getAttribute('href'));
  await press(this, this.page.locator(`form.confirmation #edit-submit, ${SUBMIT}`).first(), 'Delete');
  await waitToLeave(this, /\/redirect\/delete\//, `Could not confirm the deletion of the redirect from "${wanted}".`,
    'the confirmation form names what it refused.');
  await waitForPageLoad(this.page, budget(this));
});

module.exports = { bareSource };
