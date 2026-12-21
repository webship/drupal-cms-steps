'use strict';

// The trash of Drupal CMS (the Trash module).
//
// Deleting content in Drupal CMS does not remove it: a deleted Utility page
// or builder page moves to the trash, where it can be restored or purged.
// The trash has one listing per kind of content: `/admin/content/trash` for
// content items and `/admin/content/trash/canvas_page` for builder pages. A
// page in the trash keeps its URL alias, so the page builder refuses to
// publish another page at that alias until the first one is purged.
//
// Every step needs a logged in user who may use the trash (the administrator).
// Up to 2.2.8 the builder pages trash was "the Canvas pages trash"; the old
// phrases still work until 2.4.0, see ./drupal-cms-deprecated.js.

const { Given, When, Then } = require('./drupal-cms-deprecated').steps;
const { waitForPageLoad, waitBudget, isTimeout } = require('webship-js/tests/step-definitions/webship');
const {
  budget,
  navigate,
  fail,
} = require('@webship-js/drupal-core-steps/tests/step-definitions/drupal-helpers');
const { escapeRegex, collapse, regionText, press, waitOrFail } = require('./drupal-cms-helpers');

const TRASH_PATHS = {
  content: '/admin/content/trash',
  'builder page': '/admin/content/trash/canvas_page',
};

/**
 * Whether a step phrase names the builder pages trash ("builder pages",
 * and the deprecated "Canvas pages").
 *
 * @param {string} kind
 * @returns {boolean}
 */
function isBuilderPages(kind) {
  return /builder|canvas/i.test(kind);
}

/**
 * The trash listing a step phrase names.
 *
 * @param {string} kind - "content", "builder page" or "builder pages".
 * @returns {string}
 */
function trashPath(kind) {
  return isBuilderPages(kind) ? TRASH_PATHS['builder page'] : TRASH_PATHS.content;
}

/**
 * The name of a trash listing, for a message.
 *
 * @param {string} kind
 * @returns {string}
 */
function trashName(kind) {
  return isBuilderPages(kind) ? 'builder pages' : 'content';
}

/**
 * Open a trash listing and fail with a hint when the site refuses it.
 *
 * @param {object} world
 * @param {string} kind
 * @returns {Promise<void>}
 */
async function openTrash(world, kind) {
  await navigate(world, trashPath(kind));
  await waitOrFail(world, world.page.locator('h1').filter({ hasText: /^\s*Trash\s*$/ }).first(), 'visible', waitBudget(world, 'step'), {
    message: `The ${trashName(kind)} trash did not open.`,
    found: async () => `the page shows ${await regionText(world.page.locator('h1').first())}`,
    hint: 'log in first as a user who may use the trash, Given I am a logged in user with the "admin" user; the trash module must be installed.',
  });
}

/**
 * The rows of the open trash listing whose title is the given one. The
 * listing prints the title followed by the id, "Landing (12)".
 *
 * @param {import('playwright').Page} page
 * @param {string} title
 * @returns {import('playwright').Locator}
 */
function trashRows(page, title) {
  const cell = page.locator('td').filter({ hasText: new RegExp(`^\\s*${escapeRegex(title.trim())}(\\s*\\(\\d+\\))?\\s*$`) });
  return page.locator('table tbody tr').filter({ has: cell });
}

/**
 * The titles the open trash listing shows, for a failure message.
 *
 * @param {import('playwright').Page} page
 * @returns {Promise<string>}
 */
async function trashTitles(page) {
  const rows = await page.locator('table tbody tr').evaluateAll((trs) => trs
    .map((tr) => [...tr.cells].map((c) => c.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean)[0] || '')
    .filter((t) => t && !/^There are no deleted/i.test(t)));
  return rows.length ? rows.join(', ') : 'nothing';
}

/**
 * Open the trash: the listing of deleted content items
 * (`/admin/content/trash`), or the listing of deleted builder pages
 * (`/admin/content/trash/canvas_page`).
 *
 * Example #1: Given I am on the content trash
 * Example #2: Given I am on the builder pages trash
 * Example #3: And we are on the content trash page
 * Example #4: Given I am on the builder page trash
 * Example #5: And we are on the builder pages trash page
 *
 */
Given(/^(?:I am |we are )*on the (content|builder pages?) trash(?: page)?$/, async function (kind) {
  await openTrash(this, kind);
});

/**
 * Assert the trash holds, or does not hold, a deleted item by its title. The
 * step opens the listing itself, so it can follow a delete directly.
 *
 * Example #1: Then the content trash should hold "Old page"
 * Example #2: And the builder pages trash should hold "Landing"
 * Example #3: Then the content trash should not hold "Old page"
 * Example #4: And the builder pages trash should not hold "Landing"
 * Example #5: Then the builder page trash should hold "Pricing"
 *
 */
Then(/^the (content|builder pages?) trash should( not)* hold "([^"]*)"$/, async function (kind, notCase, title) {
  await openTrash(this, kind);
  await waitOrFail(this, trashRows(this.page, title).first(), notCase ? 'detached' : 'visible', waitBudget(this, 'step'), {
    message: notCase
      ? `The ${trashName(kind)} trash holds "${title}", which was not expected.`
      : `The ${trashName(kind)} trash does not hold "${title}".`,
    found: async () => `the trash holds: ${await trashTitles(this.page)}`,
    hint: 'use the title as the trash prints it, without the number in brackets.',
  });
});

/**
 * Restore an item from the trash, or purge it (delete it for good, which
 * also frees its URL alias): the step opens the listing, follows the
 * "Restore" or "Purge" operation of the item's row, confirms, and waits for
 * the confirmation form to send the browser back. When several deleted items
 * share the title, "purge" removes every one of them and "restore" brings
 * back the most recently deleted.
 *
 * Example #1: When I purge "Old page" from the content trash
 * Example #2: And I purge "Landing" from the builder pages trash
 * Example #3: When I restore "Old page" from the content trash
 * Example #4: And we restore "Landing" from the builder pages trash
 * Example #5: When we purge "Pricing" from the builder page trash
 *
 */
When(/^(?:I |we )*(restore|purge) "([^"]*)" from the (content|builder pages?) trash$/, async function (action, title, kind) {
  const operation = action === 'purge' ? 'Purge' : 'Restore';
  await openTrash(this, kind);
  // The listing is drawn by the server: once its table is there, so are its rows.
  await waitOrFail(this, this.page.locator('table').first(), 'attached', waitBudget(this, 'step'), {
    message: `The ${trashName(kind)} trash shows no listing.`,
    hint: 'the trash lists what was deleted since the trash module was installed.',
  });
  if (!(await trashRows(this.page, title).count())) {
    throw fail(this, {
      message: `The ${trashName(kind)} trash does not hold "${title}", so there is nothing to ${action}.`,
      cause: `the trash holds: ${await trashTitles(this.page)}`,
      hint: `delete it first: When I delete the "${title}" builder page`,
    });
  }
  let done = 0;
  let left = await trashRows(this.page, title).count();
  // A purge goes on while a row with the title is left; a restore runs once.
  while (left && (action === 'purge' || done === 0)) {
    const row = trashRows(this.page, title).first();
    // The operation may sit folded in the row's drop button: its address is read, not clicked.
    const link = row.locator('a').filter({ hasText: new RegExp(`^\\s*${operation}\\s*$`) }).first();
    await waitOrFail(this, link, 'attached', waitBudget(this, 'lookup'), {
      message: `The trash offers no "${operation}" operation for "${title}".`,
      found: async () => `the row reads "${collapse(await row.innerText())}"`,
      hint: 'a user who may not purge or restore sees no such operation.',
    });
    await navigate(this, await link.getAttribute('href'));
    const confirm = this.page.locator('form.confirmation #edit-submit, form.confirmation [data-drupal-selector="edit-submit"], [data-drupal-selector="gin-sticky-edit-submit"]').first();
    await press(this, confirm, operation, { timeout: waitBudget(this, 'page'), hint: `the ${action} asks to confirm it on a form of its own.` });
    try {
      await this.page.waitForURL((url) => !/\/(purge|restore)(\?|$)/.test(url.pathname + url.search), { timeout: waitBudget(this, 'page') });
    } catch (error) {
      if (!isTimeout(error)) throw fail(this, { message: `Could not confirm the ${action} of "${title}".`, cause: error, hint: 'the page closed during the confirmation.' });
      throw fail(this, {
        message: `The ${action} of "${title}" was not confirmed.`,
        cause: `the page says ${await regionText(this.page.locator('[data-drupal-messages], .messages').first())}`,
        hint: 'the confirmation form names what it refused.',
      });
    }
    await waitForPageLoad(this.page, budget(this));
    done += 1;
    await openTrash(this, kind);
    const now = await trashRows(this.page, title).count();
    if (now >= left) {
      throw fail(this, {
        message: `The ${action} of "${title}" left it in the ${trashName(kind)} trash.`,
        cause: `the trash holds: ${await trashTitles(this.page)}`,
        hint: 'the confirmation went through but the item stayed; check the site\'s log.',
      });
    }
    left = now;
  }
});

module.exports = { trashPath, trashRows };
