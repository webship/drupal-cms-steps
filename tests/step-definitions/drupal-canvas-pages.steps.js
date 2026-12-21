'use strict';

// The page builder: the life of a page in the editor.
//
// The steps here drive what an editor does with a builder page after the
// "Add Page" button of the Pages listing: name the page and give it a URL
// alias in the "Page data" form, read the Draft or Published badge and the
// pending changes of the top bar, work with the panels of the side menu
// (Library, Layers, Code, Pages, Templates, Brand kit), read the preview,
// remove a component or a page, and meet a publish the page builder refuses.
//
// Inserting a component, setting its options and publishing live in
// ./drupal-canvas.steps.js; patterns and media in ./drupal-canvas-library.steps.js.

const { When, Then } = require('./drupal-cms-deprecated').steps;
const {
  gotoUrl,
  smartSettle,
  waitBudget,
  eventually,
  typeLocator,
  ifShown,
  isTimeout,
  OWN_LENGTH,
} = require('webship-js/tests/step-definitions/webship');
const {
  budget,
  navigate,
  fail,
} = require('@webship-js/drupal-core-steps/tests/step-definitions/drupal-helpers');
const { canvasRequest, libraryButton, waitForEditor, startPublish } = require('./drupal-canvas.steps');
const {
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
} = require('./drupal-cms-helpers');

const PANELS = ['Library', 'Layers', 'Code', 'Pages', 'Templates', 'Brand kit'];
const OPEN_HINT = 'open a page first: When I open the "Home" builder page in the editor, or When I add a builder page from the Pages listing';

/**
 * Fail with a hint when the page is not the page builder.
 *
 * @param {object} scope - The World (or, as before 2.3.0, the Page).
 * @returns {Promise<void>}
 */
async function requireEditor(scope) {
  const world = scopeOf(scope);
  await waitOrFail(world, world.page.getByTestId('canvas-side-menu'), 'visible', waitBudget(world, 'step'), {
    message: 'The page builder is not open.',
    hint: OPEN_HINT,
  });
}

/**
 * Open a panel of the editor's side menu, unless it is already the open one.
 * The side menu buttons toggle, so an open panel is never clicked shut: the
 * button says whether its panel is open.
 *
 * @param {object} scope - The World (or the Page).
 * @param {string} name - One of PANELS.
 * @returns {Promise<import('playwright').Locator>} The primary panel.
 */
async function openPanel(scope, name) {
  const world = scopeOf(scope);
  await requireEditor(world);
  const page = world.page;
  const button = name === 'Library'
    ? libraryButton(page)
    : page.getByTestId('canvas-side-menu').getByRole('button', { name, exact: true });
  const panel = page.getByTestId('canvas-primary-panel');
  const heading = panel.locator('h4').filter({ hasText: exactText(name) }).first();
  // The side menu's buttons toggle their panel: pressed while the panel is
  // open, it closes it. The editor is up (checked above), so what the panel
  // shows now decides.
  if (!(await heading.isVisible())) {
    await press(world, button, name, { hint: `the side menu of the page builder offers: ${PANELS.join(', ')}.` });
  }
  await waitOrFail(world, heading, 'visible', waitBudget(world, 'step'), {
    message: `The "${name}" panel of the page builder did not open.`,
    found: () => regionText(panel),
    hint: `the side menu of the page builder offers: ${PANELS.join(', ')}.`,
  });
  return panel;
}

/**
 * The row of a component in the Layers panel, by its visible name. Layers
 * nest, so the row is found through its own name element, never through a
 * parent that contains it.
 *
 * @param {object} scope - The World (or the Page).
 * @param {string} label
 * @returns {Promise<import('playwright').Locator>}
 */
async function layerRow(scope, label) {
  const world = scopeOf(scope);
  const panel = await openPanel(world, 'Layers');
  const names = panel.locator('[id^="layer-"][id$="-name"]');
  const name = names.filter({ hasText: exactText(label) }).first();
  await waitOrFail(world, name, 'visible', waitBudget(world, 'step'), {
    message: `The Layers panel of the page builder lists no "${label}" component.`,
    found: async () => `the layers are: ${(await readTexts(names)).join(', ') || 'none'}`,
    hint: 'use the name the Layers panel shows for the component.',
  });
  return name;
}

/**
 * Choose an entry of the contextual menu the editor opened.
 *
 * @param {object} scope - The World (or the Page).
 * @param {string} entry - The start of the entry's text ("Delete", "Create pattern").
 * @returns {Promise<void>}
 */
async function chooseMenuEntry(scope, entry) {
  const world = scopeOf(scope);
  const item = world.page.getByRole('menuitem', { name: new RegExp(`^${escapeRegex(entry)}`) }).first();
  await waitOrFail(world, item, 'visible', waitBudget(world, 'step'), {
    message: `The contextual menu offers no "${entry}" entry.`,
    found: async () => `the entries are: ${(await readTexts(world.page.getByRole('menuitem'))).join(', ') || 'none'}`,
    hint: 'right-click the item first; an entry the item does not allow is not offered.',
  });
  await press(world, item, entry);
}

/**
 * The text of the top bar's review button: "No changes" or "Review N changes".
 *
 * @param {object} world
 * @returns {Promise<string>}
 */
async function reviewText(world) {
  return collapse(await world.page.getByTestId('canvas-publish-review').innerText({ timeout: waitBudget(world, 'lookup') }));
}

// ---------------------------------------------------------------------------
// A new page
// ---------------------------------------------------------------------------

/**
 * Add a builder page the way an editor does: the "Add Page" button of the
 * Pages listing (`/admin/content/pages`), which creates an unpublished
 * "Untitled page" and opens it in the editor. Name it and give it a URL alias
 * with "I set the builder page ... to ...", then publish. Needs a logged in
 * user who may create builder pages.
 *
 * Example #1: When I add a builder page from the Pages listing
 * Example #2: And I add a builder page from the Pages listing
 * Example #3: When we add a builder page from the Pages listing
 * Example #4: Given I add a new builder page from the Pages listing
 * Example #5: And we add a new builder page from the Pages listing
 *
 */
When(/^(?:I |we )*add a (?:new )?builder page from the Pages listing$/, OWN_LENGTH, async function () {
  await inEditorTime(this, 'Adding a builder page from the Pages listing', async () => {
    await navigate(this, '/admin/content/pages');
    const add = this.page.locator('a[data-drupal-link-system-path="admin/content/pages/add"], .local-actions__item a[href*="/admin/content/pages/add"]').first();
    await waitOrFail(this, add, 'visible', waitBudget(this, 'step'), {
      message: 'The Pages listing shows no "Add Page" button.',
      found: () => regionText(this.page.locator('h1').first()),
      hint: 'log in first as a user who may create builder pages: Given I am a logged in user with the "admin" user',
    });
    await press(this, add, 'Add Page');
    await waitForEditor(this, 'The page builder did not open on the new page.');
    await waitOrFail(this, this.page.getByTestId('canvas-page-data-form').locator('[name="title[0][value]"]'), 'visible', waitBudget(this, 'step'), {
      message: 'The "Page data" form of the new page did not show.',
      found: () => regionText(this.page.getByTestId('canvas-contextual-panel')),
      hint: 'the form shows when no component is selected.',
    });
  });
});

/**
 * Set a field of the page in the editor's "Page data" form, by its label:
 * "Title", "URL alias", "Meta description", "Page title" (the SEO title).
 * The field is typed into the way an editor types and left; the editor then
 * keeps the value as a pending change, which the step reads back through the
 * authoring API. Where two fields share a label ("Title" is also an Open
 * Graph field) the first one, the page's own, is used.
 *
 * Example #1: When I set the builder page "Title" to "Landing"
 * Example #2: And I set the builder page "URL alias" to "/landing"
 * Example #3: When we set the builder page "Meta description" to "What the page is about."
 * Example #4: And I set the builder page "Title" to "About us"
 * Example #5: And we set the builder page "URL alias" to "/about-us"
 *
 */
When(/^(?:I |we )*set the builder page "([^"]*)" to "([^"]*)"$/, async function (label, value) {
  await requireEditor(this);
  const tab = this.page.getByTestId('canvas-contextual-panel--page-data');
  await ifShown(tab, this, async (shown) => {
    if ((await shown.getAttribute('aria-selected')) === 'false') await press(this, shown, 'Page data');
  });
  const form = this.page.getByTestId('canvas-page-data-form');
  const field = form.getByLabel(label, { exact: true }).first();
  await waitOrFail(this, field, 'visible', waitBudget(this, 'step'), {
    message: `The "Page data" form of the page builder has no "${label}" field.`,
    found: async () => `the fields are: ${[...new Set(await readTexts(form.locator('label')))].slice(0, 12).join(', ') || 'none'}`,
    hint: 'the form shows when no component is selected; its first fields are "Title", "URL alias" and "Meta description".',
  });
  const name = await field.getAttribute('name');
  const pageId = (this.page.url().match(/canvas_page\/(\d+)/) || [])[1];
  await typeLocator(this.page, field, value, { world: this, name: label, leave: 'Tab' });
  if (!pageId) return;
  // The proof that the editor took the value is its auto-save: the pending
  // version of the page, read back through the authoring API, holds it.
  await eventually(this, async () => {
    const result = await canvasRequest(this.page, `/canvas/api/v0/layout/canvas_page/${pageId}`);
    return result.ok && result.data && result.data.entity_form_fields ? result.data.entity_form_fields[name] : null;
  }, (saved) => saved === value, {
    timeout: waitBudget(this, 'page'),
    message: `The page builder did not keep "${value}" in the "${label}" field as a pending change.`,
    found: (saved) => (saved === null || saved === undefined ? 'the pending version of the page could not be read' : `the pending version holds "${saved}"`),
    hint: 'the editor saves a field when it loses the focus; a value the form refuses shows an error under the field.',
  });
  await smartSettle(this.page, budget(this));
});

// ---------------------------------------------------------------------------
// The top bar: status and pending changes
// ---------------------------------------------------------------------------

/**
 * Assert the status badge the editor's top bar shows next to the page title:
 * "Draft" for a page that was never published or was unpublished, and
 * "Published" once it is live.
 *
 * Example #1: Then the page builder should show the page as "Draft"
 * Example #2: And the page builder should show the page as "Published"
 * Example #3: Then the page builder should not show the page as "Published"
 * Example #4: And the page builder should not show the page as "Draft"
 * Example #5: Then the page builder should show the page as "Changed"
 *
 */
Then(/^the page builder should( not)* show the page as "([^"]*)"$/, async function (notCase, status) {
  await requireEditor(this);
  const bar = this.page.getByTestId('canvas-topbar');
  await waitOrFail(this, bar.locator('span').filter({ hasText: exactText(status) }).first(), notCase ? 'hidden' : 'visible', waitBudget(this, 'step'), {
    message: notCase ? `The page builder shows the page as "${status}".` : `The page builder does not show the page as "${status}".`,
    found: async () => `the top bar reads ${await regionText(bar)}`,
    hint: notCase ? 'publish the page first: When I publish the page builder changes through the editor' : 'a page is "Draft" until it is published, and "Published" after.',
  });
});

/**
 * Assert how many pending changes the editor's top bar reports: "No changes"
 * for none, "Review N changes" otherwise. The count is site-wide, as the
 * review list is.
 *
 * Example #1: Then the page builder should have no pending changes
 * Example #2: And the page builder should have 1 pending change
 * Example #3: Then the page builder should have 2 pending changes
 * Example #4: And the page builder should have at least 1 pending change
 * Example #5: Then the page builder should have at least 2 pending changes
 *
 */
Then(/^the page builder should have (no|at least \d+|\d+) pending changes?$/, async function (expected) {
  await requireEditor(this);
  const want = expected === 'no' ? 0 : parseInt(expected.replace(/\D+/g, ''), 10);
  const atLeast = /^at least/.test(expected);
  const count = (text) => (/no changes/i.test(text) ? 0 : parseInt((String(text).match(/(\d+)/) || [0, '0'])[1], 10));
  await eventually(this, () => reviewText(this), (text) => (atLeast ? count(text) >= want : count(text) === want), {
    message: `Expected the page builder to have ${expected} pending change(s).`,
    found: (text) => `the review button reads "${text}"`,
    hint: 'the count is site-wide: discard what other scenarios left with When I discard the pending page builder changes',
  });
});

/**
 * Publish through the editor's Review widget and expect it to be refused:
 * the widget stays open and names the reason, which the step reads. The
 * case a tester meets first is a URL alias that a page in the trash still
 * holds ("The alias /landing is already in use in this language.").
 *
 * Example #1: Then publishing the page builder changes through the editor should fail with "is already in use"
 * Example #2: And publishing the page builder changes through the editor should fail with "The alias /landing is already in use in this language."
 * Example #3: Then publishing the page builder changes through the editor should fail with "already in use"
 * Example #4: And publishing the page builder changes through the editor should fail with "1 Error"
 * Example #5: Then publishing the page builder changes through the editor should fail with "alias"
 *
 */
Then(/^publishing the page builder changes through the editor should fail with "([^"]*)"$/, OWN_LENGTH, async function (message) {
  await inEditorTime(this, 'Publishing the page builder changes through the editor', async () => {
    await requireEditor(this);
    await startPublish(this);
    const review = this.page.getByTestId('canvas-publish-review');
    const content = this.page.getByTestId('canvas-publish-reviews-content');
    await waitOrFail(this, content.filter({ hasText: message }), 'visible', editorWait(this), {
      message: `Publishing was not refused with "${message}".`,
      found: async () => ((await readTexts(content)).length
        ? `the review widget reads ${await regionText(content)}`
        : `the review widget closed and the button reads ${await regionText(review)}`),
      hint: 'when the publish succeeds the widget closes and the button reads "No changes".',
    });
    await this.page.keyboard.press('Escape');
  });
});

/**
 * Discard every pending page builder change (the auto-saves of the editor
 * and of the API steps) through the authoring API, which is what "Discard
 * changes" in the Review widget does for one item. Use it to leave the site
 * as it was after a scenario that changed a page without publishing. An open
 * editor is loaded again.
 *
 * Example #1: When I discard the pending page builder changes
 * Example #2: And I discard the pending page builder changes
 * Example #3: When we discard the pending page builder changes
 * Example #4: And we discard the page builder changes
 * Example #5: Then I discard the page builder changes
 *
 */
When(/^(?:I |we )*discard the (?:pending )?page builder changes$/, OWN_LENGTH, async function () {
  await inEditorTime(this, 'Discarding the pending page builder changes', async () => {
    const pending = await canvasRequest(this.page, '/canvas/api/v0/auto-saves/pending');
    if (!pending.ok) {
      throw fail(this, {
        message: 'Could not read the pending page builder changes.',
        cause: `the auto-save API answered ${pending.status}`,
        hint: 'log in first as a user who may edit builder pages: Given I am a logged in user with the "admin" user',
      });
    }
    const items = pending.data && pending.data.data && !Array.isArray(pending.data.data) ? Object.values(pending.data.data) : [];
    for (const item of items) {
      const result = await canvasRequest(this.page, `/canvas/api/v0/auto-saves/${item.entity_type}/${item.entity_id}`, { method: 'DELETE' });
      if (!result.ok) {
        throw fail(this, {
          message: `Could not discard the pending change of "${item.label}".`,
          cause: `the auto-save API answered ${result.status}`,
          hint: 'a change another user holds open may be refused; discard it in the Review widget.',
        });
      }
    }
    if (/\/canvas\/editor\//.test(this.page.url())) {
      await gotoUrl(this.page, this.page.url());
      await waitForEditor(this, 'The page builder did not open again after the changes were discarded.');
    }
  });
});

// ---------------------------------------------------------------------------
// Panels of the side menu
// ---------------------------------------------------------------------------

/**
 * Open a panel of the editor's side menu: Library, Layers, Code, Pages,
 * Templates or Brand kit. A panel that is already open stays open.
 *
 * Example #1: When I open the "Layers" panel in the page builder
 * Example #2: And I open the "Pages" panel in the page builder
 * Example #3: When we open the "Templates" panel in the page builder
 * Example #4: And I open the "Brand kit" panel in the page builder
 * Example #5: When I open the "Code" panel in the page builder
 *
 */
When(/^(?:I |we )*open the "(Library|Layers|Code|Pages|Templates|Brand kit)" panel in the page builder$/, async function (name) {
  await openPanel(this, name);
  await smartSettle(this.page, budget(this));
});

/**
 * Assert the open panel of the editor lists, or does not list, an entry by
 * its visible text: a page in "Pages" ("Home"), a template in "Templates"
 * ("Full content template", "Mercury theme"), a component in "Layers"
 * ("Heading"). The whole text of an entry is matched. The panel is opened
 * first when another one is showing.
 *
 * Example #1: Then the page builder "Pages" panel should list "Home"
 * Example #2: And the page builder "Templates" panel should list "Full content template"
 * Example #3: Then the page builder "Layers" panel should list "Heading"
 * Example #4: And the page builder "Layers" panel should not list "Image"
 * Example #5: Then the page builder "Pages" panel should not list "Old landing"
 *
 */
Then(/^the page builder "(Layers|Code|Pages|Templates|Brand kit)" panel should( not)* list "([^"]*)"$/, async function (name, notCase, label) {
  const panel = await openPanel(this, name);
  // The Pages panel prints the path after the title ("Home /home"): match the start there.
  const pattern = name === 'Pages'
    ? new RegExp(`^\\s*${escapeRegex(label.trim())}(\\s+/\\S*)?\\s*$`)
    : exactText(label);
  await waitOrFail(this, panel.locator('span').filter({ hasText: pattern }).first(), notCase ? 'detached' : 'visible', waitBudget(this, 'step'), {
    message: notCase
      ? `The "${name}" panel of the page builder should not list "${label}".`
      : `The "${name}" panel of the page builder should list "${label}".`,
    found: async () => `the panel reads: ${(await readTexts(panel)).join(' | ').slice(0, 400) || 'nothing'}`,
    hint: 'the whole text of an entry is matched, letter case included.',
  });
});

/**
 * Select a component of the page through the Layers panel, which opens its
 * settings form on the right, ready for "I set the page builder component
 * option ...". Use the name the Layers panel shows.
 *
 * Example #1: When I select the "Heading" component in the page builder Layers
 * Example #2: And I select the "Image" component in the page builder Layers
 * Example #3: When we select the "Text" component in the page builder Layers
 * Example #4: And we select the "Hero CTA" component in the page builder Layers
 * Example #5: Given I select the "Button" component in the page builder Layers
 *
 */
When(/^(?:I |we )*select the "([^"]*)" component in the page builder Layers$/, async function (label) {
  const row = await layerRow(this, label);
  await press(this, row, label);
  try {
    await this.page.waitForURL(/\/component\/[0-9a-f-]+/i, { timeout: waitBudget(this, 'step') });
  } catch (error) {
    if (!isTimeout(error)) throw fail(this, { message: `Could not select the "${label}" component.`, cause: error, hint: 'the editor closed while the component was selected.' });
    throw fail(this, {
      message: `Selecting the "${label}" component did not select it in the editor.`,
      cause: `the editor stays on ${this.page.url()}`,
      hint: 'click the name of the layer, not its toggle.',
    });
  }
  await waitOrFail(this, this.page.locator('[data-testid^="canvas-component-form-"]').first(), 'visible', waitBudget(this, 'step'), {
    message: `Selecting the "${label}" component did not open its settings form.`,
    hint: 'a component without options shows no form; select one that has.',
  });
  await smartSettle(this.page, budget(this));
});

/**
 * Delete, or duplicate, a component of the page through the contextual menu
 * of its row in the Layers panel, and wait until the panel shows the result.
 * The change is pending until it is published.
 *
 * Example #1: When I delete the "Heading" component in the page builder Layers
 * Example #2: And I duplicate the "Heading" component in the page builder Layers
 * Example #3: When we delete the "Image" component in the page builder Layers
 * Example #4: And we duplicate the "Text" component in the page builder Layers
 * Example #5: Then I delete the "Button" component in the page builder Layers
 *
 */
When(/^(?:I |we )*(delete|duplicate) the "([^"]*)" component in the page builder Layers$/, async function (action, label) {
  const row = await layerRow(this, label);
  const names = this.page.getByTestId('canvas-primary-panel').locator('[id^="layer-"][id$="-name"]').filter({ hasText: exactText(label) });
  // The layers are on screen (layerRow waited for them): count them before the change.
  const before = await names.count();
  await press(this, row, label, { button: 'right' });
  await chooseMenuEntry(this, action === 'delete' ? 'Delete' : 'Duplicate');
  const want = action === 'delete' ? before - 1 : before + 1;
  await eventually(this, () => names.count(), (n) => n === want, {
    message: `The Layers panel of the page builder did not show the "${label}" component ${action === 'delete' ? 'deleted' : 'duplicated'}.`,
    found: (n) => `${n} layer(s) named "${label}", ${before} before`,
    hint: 'a component the page template locks cannot be deleted or duplicated.',
  });
  await smartSettle(this.page, budget(this));
});

// ---------------------------------------------------------------------------
// The preview
// ---------------------------------------------------------------------------

/**
 * Assert the editor's preview shows, or does not show, a text: what the
 * page will look like with the pending changes, before anything is
 * published. The text is read inside the preview frame.
 *
 * Example #1: Then the page builder preview should show "Welcome"
 * Example #2: And the page builder preview should show "Your heading goes here"
 * Example #3: Then the page builder preview should not show "Old heading"
 * Example #4: And the page builder preview should not show "Lorem ipsum"
 * Example #5: Then the page builder preview should show "Heading from the editor"
 *
 */
Then(/^the page builder preview should( not)* show "([^"]*)"$/, async function (notCase, text) {
  await requireEditor(this);
  const body = this.page.frameLocator('iframe[title="Preview"]').locator('body');
  // The preview draws the page again after each auto-save.
  await waitOrFail(this, body.filter({ hasText: text }), notCase ? 'detached' : 'attached', waitBudget(this, 'page'), {
    message: notCase ? `The page builder preview shows "${text}".` : `The page builder preview does not show "${text}".`,
    found: async () => `the preview reads ${await regionText(body)}`,
    hint: notCase ? 'remove it first: When I delete the "Heading" component in the page builder Layers' : 'set it first: When I set the page builder component option "Heading" to "Welcome"',
  });
});

// ---------------------------------------------------------------------------
// The page list of the editor
// ---------------------------------------------------------------------------

/**
 * Delete a builder page the way an editor does: the "Pages" panel of the
 * editor, the page's contextual menu, "Delete page", then the confirmation.
 * The page leaves the list and its address answers 404. With the Trash
 * module (Drupal CMS ships it) the page is kept in the trash together with
 * its URL alias, until it is purged or restored.
 *
 * Example #1: When I delete the "Landing" page from the page builder page list
 * Example #2: And I delete the "Pricing" page from the page builder page list
 * Example #3: When we delete the "Team" page from the page builder page list
 * Example #4: And we delete the "Events" page from the page builder page list
 * Example #5: Then I delete the "Support" page from the page builder page list
 *
 */
When(/^(?:I |we )*delete the "([^"]*)" page from the page builder page list$/, OWN_LENGTH, async function (title) {
  await inEditorTime(this, `Deleting the "${title}" page from the page builder page list`, async () => {
    const panel = await openPanel(this, 'Pages');
    const pattern = new RegExp(`^\\s*${escapeRegex(title.trim())}(\\s+/\\S*)?\\s*$`);
    const items = panel.locator('[data-testid="canvas-page-list"] [data-canvas-page-id]');
    const item = items.filter({ hasText: pattern }).first();
    await waitOrFail(this, item, 'visible', waitBudget(this, 'step'), {
      message: `The page list of the page builder shows no "${title}" page.`,
      found: async () => `the pages are: ${(await readTexts(items)).join(', ') || 'none'}`,
      hint: 'use the title the page list shows.',
    });
    const pageId = await item.getAttribute('data-canvas-page-id');
    await item.hover({ timeout: waitBudget(this, 'lookup') });
    await press(this, item.getByRole('button', { name: 'Open contextual menu' }), `the menu of "${title}"`);
    await chooseMenuEntry(this, 'Delete page');
    await press(this, this.page.getByRole('alertdialog').getByRole('button', { name: 'Delete page', exact: true }), 'Delete page', {
      hint: 'the page builder asks to confirm a delete in a dialog.',
    });
    await waitOrFail(this, panel.locator(`[data-testid="canvas-page-list"] [data-canvas-page-id="${pageId}"]`), 'detached', waitBudget(this, 'page'), {
      message: `The "${title}" page stays in the page list of the page builder after the delete.`,
      hint: 'a page that is the site\'s front page cannot be deleted.',
    });
    await smartSettle(this.page, budget(this));
  });
});

module.exports = { openPanel, layerRow, chooseMenuEntry, requireEditor, exactText, escapeRegex };
