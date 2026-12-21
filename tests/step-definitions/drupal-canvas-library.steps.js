'use strict';

// The page builder: patterns, templates and media.
//
// A pattern is a component (with what it holds) saved to the Library under a
// name, to be inserted again on any page. A template is what the page builder
// renders around or instead of a page: a content template for the items of a
// content type, a page template for the regions of the theme. Media reaches a
// component through Drupal's media library, which the page builder opens from
// the component's settings form ("Add media"), the same dialog a content
// form uses.

const path = require('path');
const fs = require('fs');
const { When, Then } = require('./drupal-cms-deprecated').steps;
const {
  smartSettle,
  waitBudget,
  eventually,
  fillLocator,
  isTimeout,
  OWN_LENGTH,
} = require('webship-js/tests/step-definitions/webship');
const { budget, fail } = require('@webship-js/drupal-core-steps/tests/step-definitions/drupal-helpers');
const { canvasRequest, openLibrary } = require('./drupal-canvas.steps');
const { openPanel, layerRow, chooseMenuEntry, requireEditor } = require('./drupal-canvas-pages.steps');
const {
  editorWait,
  inEditorTime,
  scopeOf,
  exactText,
  readTexts,
  regionText,
  press,
  waitOrFail,
} = require('./drupal-cms-helpers');

const MEDIA_DIALOG = '.ui-dialog.media-library-widget-modal';

/**
 * The patterns of the page builder's Library, as the authoring API lists
 * them.
 *
 * @param {object} scope - The World (or, as before 2.3.0, the Page).
 * @returns {Promise<Array<{id: string, name: string}>>}
 */
async function listPatterns(scope) {
  const world = scopeOf(scope);
  const result = await canvasRequest(world.page, '/canvas/api/v0/config/pattern');
  if (!result.ok) {
    throw fail(world, {
      message: 'Could not read the page builder patterns.',
      cause: `the pattern API answered ${result.status}`,
      hint: 'log in first as a user who may edit builder pages: Given I am a logged in user with the "admin" user',
    });
  }
  const data = result.data;
  const entries = Array.isArray(data) ? data.map((p) => [p.id, p]) : Object.entries(data || {});
  return entries.map(([id, p]) => ({ id, name: (p && p.name) || id }));
}

/**
 * Wait until the pattern API lists, or no longer lists, a pattern.
 *
 * @param {object} world
 * @param {string} name
 * @param {boolean} wanted - true to wait for it, false to wait for it to go.
 * @param {string} message
 * @param {string} hint
 * @returns {Promise<void>}
 */
async function waitForPattern(world, name, wanted, message, hint) {
  await eventually(world, () => listPatterns(world), (patterns) => patterns.some((p) => p.name === name) === wanted, {
    message,
    found: (patterns) => `the patterns are: ${(patterns || []).map((p) => `"${p.name}"`).join(', ') || 'none'}`,
    hint,
  });
}

/**
 * The media fieldset of the selected component's settings form, by the label
 * of the option ("Image").
 *
 * @param {object} world
 * @param {string} label
 * @returns {Promise<import('playwright').Locator>}
 */
async function mediaFieldset(world, label) {
  await requireEditor(world);
  const form = world.page.locator('[data-testid^="canvas-component-form-"]').first();
  const fieldsets = form.locator('fieldset[data-canvas-media-library-fieldset="true"]');
  const fieldset = fieldsets.filter({ has: world.page.locator('legend').filter({ hasText: exactText(label) }) }).first();
  await waitOrFail(world, fieldset, 'visible', waitBudget(world, 'step'), {
    message: `The selected component has no media option labelled "${label}".`,
    found: async () => `the media options are: ${(await readTexts(fieldsets.locator('legend'))).join(', ') || 'none'}`,
    hint: 'select a component that takes media first: When I select the "Image" component in the page builder Layers',
  });
  return fieldset;
}

// ---------------------------------------------------------------------------
// Patterns
// ---------------------------------------------------------------------------

/**
 * Save a component of the page as a pattern, the way a site builder does:
 * the component's contextual menu in the Layers panel, "Create pattern", a
 * name, "Add to library". The step waits until the Library has the pattern.
 *
 * Example #1: When I save the "Heading" component as the page builder pattern "Page heading"
 * Example #2: And I save the "Hero CTA" component as the page builder pattern "Campaign hero"
 * Example #3: When we save the "Section" component as the page builder pattern "Two columns"
 * Example #4: And we save the "Image" component as the page builder pattern "Wide image"
 * Example #5: Given I save the "Group" component as the page builder pattern "Team card"
 *
 */
When(/^(?:I |we )*save the "([^"]*)" component as the page builder pattern "([^"]*)"$/, OWN_LENGTH, async function (component, name) {
  await inEditorTime(this, `Saving the "${component}" component as the pattern "${name}"`, async () => {
    const row = await layerRow(this, component);
    await press(this, row, component, { button: 'right' });
    await chooseMenuEntry(this, 'Create pattern');
    const dialog = this.page.getByRole('dialog').filter({ has: this.page.locator('#patternName') }).first();
    await waitOrFail(this, dialog, 'visible', waitBudget(this, 'step'), {
      message: 'The "Create pattern" dialog did not open.',
      hint: 'the menu of a layer offers "Create pattern" for a component that can be one.',
    });
    await fillLocator(this.page, dialog.locator('#patternName'), name, 'Pattern name');
    await press(this, dialog.getByRole('button', { name: 'Add to library' }), 'Add to library');
    await waitOrFail(this, dialog, 'hidden', waitBudget(this, 'page'), {
      message: `The "Create pattern" dialog stays open: the pattern "${name}" was not saved.`,
      found: () => regionText(dialog),
      hint: 'a name another pattern has is refused; choose another.',
    });
    await waitForPattern(this, name, true, `The page builder Library did not get the pattern "${name}".`,
      'the dialog closed, but the pattern API does not list the pattern; check the site\'s log.');
    await smartSettle(this.page, budget(this));
  });
});

/**
 * Assert the page builder's Library holds, or does not hold, a pattern by
 * its name, through the authoring API the editor fills its Patterns tab
 * from, so no page has to be open in the editor.
 *
 * Example #1: Then the page builder pattern library should list the "Page heading" pattern
 * Example #2: And the page builder pattern library should list the "Campaign hero" pattern
 * Example #3: Then the page builder pattern library should not list the "Old banner" pattern
 * Example #4: And the page builder pattern library should not list the "Page heading" pattern
 * Example #5: Then the page builder pattern library should list the "Two columns" pattern
 *
 */
Then(/^the page builder pattern library should( not)* list the "([^"]*)" pattern$/, async function (notCase, name) {
  await waitForPattern(this, name, !notCase,
    notCase ? `The page builder pattern library lists the "${name}" pattern.` : `The page builder pattern library does not list the "${name}" pattern.`,
    notCase ? `delete it first: When I delete the "${name}" page builder pattern` : `save one first: When I save the "Heading" component as the page builder pattern "${name}"`);
});

/**
 * Delete a pattern from the page builder's Library through its contextual
 * menu in the Patterns tab ("Delete pattern"), and wait until the Library no
 * longer has it. Pages that already hold a copy of the pattern keep it.
 *
 * Example #1: When I delete the "Page heading" page builder pattern
 * Example #2: And I delete the "Campaign hero" page builder pattern
 * Example #3: When we delete the "Two columns" page builder pattern
 * Example #4: And we delete the "Wide image" page builder pattern
 * Example #5: Then I delete the "Team card" page builder pattern
 *
 */
When(/^(?:I |we )*delete the "([^"]*)" page builder pattern$/, OWN_LENGTH, async function (name) {
  await inEditorTime(this, `Deleting the "${name}" pattern`, async () => {
    await requireEditor(this);
    await openLibrary(this);
    await press(this, this.page.getByTestId('canvas-library-patterns-tab-select'), 'Patterns tab');
    const tab = this.page.getByTestId('canvas-library-patterns-tab-content');
    const row = tab.locator(`[data-canvas-type="pattern"][data-canvas-name="${name.replace(/"/g, '\\"')}"]`).first();
    await waitOrFail(this, row, 'visible', waitBudget(this, 'step'), {
      message: `The page builder Library shows no "${name}" pattern to delete.`,
      found: async () => `the patterns are: ${(await listPatterns(this).catch(() => [])).map((p) => `"${p.name}"`).join(', ') || 'none'}`,
      hint: 'use the name the Patterns tab shows.',
    });
    await press(this, row, name, { button: 'right' });
    await chooseMenuEntry(this, 'Delete pattern');
    // The editor asks "Are you sure you want to delete ...?" in a dialog.
    const confirm = this.page.getByRole('dialog').or(this.page.getByRole('alertdialog'))
      .filter({ hasText: 'Delete pattern' })
      .getByRole('button', { name: 'Delete', exact: true });
    await press(this, confirm, 'Delete', { hint: 'the page builder asks to confirm a delete in a dialog.' });
    await waitForPattern(this, name, false, `The "${name}" pattern is still in the page builder Library after the delete.`,
      'a pattern another user holds open is deleted once that editor is closed.');
    await smartSettle(this.page, budget(this));
  });
});

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

/**
 * Open a template from the Templates panel of the editor, by the name the
 * panel shows: a content template ("Full content template", under its
 * content type) or a page template ("Mercury theme"). The editor then shows
 * the template instead of a page, with the template's name in the top bar.
 *
 * Example #1: When I open the "Full content template" template in the page builder
 * Example #2: And I open the "Mercury theme" template in the page builder
 * Example #3: When we open the "Full content template" template in the page builder
 * Example #4: And we open the "Teaser template" template in the page builder
 * Example #5: Given I open the "Full content template" template in the page builder
 *
 */
When(/^(?:I |we )*open the "([^"]*)" template in the page builder$/, OWN_LENGTH, async function (name) {
  await inEditorTime(this, `Opening the "${name}" template in the page builder`, async () => {
    const panel = await openPanel(this, 'Templates');
    const links = panel.getByRole('link');
    const link = links.filter({ hasText: exactText(name) }).first();
    await waitOrFail(this, link, 'visible', waitBudget(this, 'step'), {
      message: `The Templates panel of the page builder lists no "${name}" template.`,
      found: async () => `the templates are: ${(await readTexts(links)).join(', ') || 'none'}`,
      hint: 'use the name the Templates panel shows.',
    });
    const href = String(await link.getAttribute('href')).replace(/\/$/, '');
    await press(this, link, name);
    try {
      await this.page.waitForURL((url) => url.pathname.replace(/\/$/, '') === href, { timeout: waitBudget(this, 'page') });
    } catch (error) {
      if (!isTimeout(error)) throw fail(this, { message: `Could not open the "${name}" template.`, cause: error, hint: 'the editor closed while the template opened.' });
      throw fail(this, {
        message: `The page builder did not open the "${name}" template.`,
        cause: `the editor stays on ${this.page.url()}`,
        hint: 'a template opens in the same editor; wait for the page to load first.',
      });
    }
    await waitOrFail(this, this.page.getByTestId('canvas-navigation-button'), 'visible', editorWait(this), {
      message: `The page builder did not show the "${name}" template.`,
      hint: 'on a slow runner raise worldParameters.editorWait (DRUPAL_EDITOR_WAIT).',
    });
    await smartSettle(this.page, budget(this));
  });
});

/**
 * Assert what the editor is working on, as its top bar names it: a page by
 * its title ("Home"), or a template ("Utility page - Full content
 * template").
 *
 * Example #1: Then the page builder should be editing "Utility page - Full content template"
 * Example #2: And the page builder should be editing "Home"
 * Example #3: Then the page builder should not be editing "Home"
 * Example #4: And the page builder should be editing "Landing"
 * Example #5: Then the page builder should not be editing "Untitled page"
 *
 */
Then(/^the page builder should( not)* be editing "([^"]*)"$/, async function (notCase, name) {
  await requireEditor(this);
  const title = this.page.getByTestId('canvas-navigation-button');
  await waitOrFail(this, title.filter({ hasText: exactText(name) }), notCase ? 'detached' : 'visible', waitBudget(this, 'step'), {
    message: notCase ? `The page builder is editing "${name}".` : `The page builder is not editing "${name}".`,
    found: async () => `the top bar names ${await regionText(title)}`,
    hint: 'open what it should edit first: When I open the "Home" builder page in the editor',
  });
});

// ---------------------------------------------------------------------------
// Media
// ---------------------------------------------------------------------------

/**
 * Open Drupal's media library from a media option of the component selected
 * in the editor (the "Add media" button under the option's label), and wait
 * for the dialog. Continue with "I upload ... to the media library ..." or
 * the core pack's "I select the media ..." and "I insert the selected media".
 *
 * Example #1: When I open the media library of the page builder component option "Image"
 * Example #2: And I open the media library of the page builder component option "Image"
 * Example #3: When we open the media library of the page builder component option "Video"
 * Example #4: And we open the media library of the page builder component option "Logo"
 * Example #5: Given I open the media library of the page builder component option "Background image"
 *
 */
When(/^(?:I |we )*open the media library of the page builder component option "([^"]*)"$/, OWN_LENGTH, async function (label) {
  await inEditorTime(this, `Opening the media library of "${label}"`, async () => {
    const fieldset = await mediaFieldset(this, label);
    await press(this, fieldset.locator('[data-canvas-media-library-open-button="true"]').first(), 'Add media');
    await waitOrFail(this, this.page.locator(MEDIA_DIALOG).first(), 'visible', waitBudget(this, 'page'), {
      message: `The media library did not open for the option "${label}".`,
      hint: 'the site\'s media library needs at least one media type the option accepts.',
    });
    await smartSettle(this.page, budget(this));
  });
});

/**
 * Upload a file in the open media library dialog and save it as a media
 * item with its alternative text (required for images): "Add file", the
 * alternative text, "Save". The new item comes back selected in the library,
 * ready for the core pack's "I insert the selected media". The path is
 * relative to the project root. Works in the dialog a content form opens
 * and in the one the page builder opens.
 *
 * Example #1: When I upload "tests/fixtures/sample.png" to the media library with the alternative text "A blue sample image"
 * Example #2: And I upload "tests/fixtures/team.jpg" to the media library with the alternative text "The team in the office"
 * Example #3: When we upload "tests/fixtures/logo.png" to the media library with the alternative text "Company logo"
 * Example #4: And we upload "fixtures/banner.webp" to the media library with the alternative text "Spring campaign banner"
 * Example #5: Given I upload "tests/fixtures/sample.png" to the media library with the alternative text "Sample"
 *
 */
When(/^(?:I |we )*upload "([^"]*)" to the media library with the alternative text "([^"]*)"$/, OWN_LENGTH, async function (file, alt) {
  const absolute = path.isAbsolute(file) ? file : path.resolve(process.cwd(), file);
  if (!fs.existsSync(absolute)) {
    throw fail(this, {
      message: `The file "${file}" does not exist.`,
      cause: `looked for ${absolute}`,
      hint: 'give the path relative to the project root, where cucumber-js runs.',
    });
  }
  await inEditorTime(this, `Uploading "${file}" to the media library`, async () => {
    const dialog = this.page.locator(MEDIA_DIALOG).first();
    await waitOrFail(this, dialog, 'visible', waitBudget(this, 'step'), {
      message: 'The media library dialog is not open.',
      hint: 'open it first: When I open the media library of the page builder component option "Image", or the core pack\'s When I open the "Image" media library',
    });
    const name = path.basename(absolute);
    await dialog.locator('input[type="file"]').first().setInputFiles(absolute, { timeout: waitBudget(this, 'lookup') });
    // The upload, then the form of the new media item, come back by AJAX.
    const altField = dialog.locator('input[name$="[alt]"]').first();
    await waitOrFail(this, altField, 'visible', waitBudget(this, 'page'), {
      message: `The media library did not take "${file}".`,
      found: () => regionText(dialog),
      hint: 'a file of a type or a size the media type refuses is named in the dialog.',
    });
    await fillLocator(this.page, altField, alt, 'Alternative text');
    await press(this, dialog.locator('.ui-dialog-buttonpane').getByRole('button', { name: 'Save', exact: true }), 'Save');
    await waitOrFail(this, dialog.locator('.media-library-item').filter({ hasText: name }).first(), 'visible', waitBudget(this, 'page'), {
      message: `The media library did not save "${file}" as a media item.`,
      found: () => regionText(dialog),
      hint: 'a required field of the media type the step does not fill is named in the dialog.',
    });
    await smartSettle(this.page, budget(this));
  });
});

/**
 * Assert a media option of the component selected in the editor holds, or
 * does not hold, a media item by its name, as the settings form shows it
 * after "Insert selected".
 *
 * Example #1: Then the page builder component option "Image" should hold the media "sample.png"
 * Example #2: And the page builder component option "Image" should hold the media "Team photo"
 * Example #3: Then the page builder component option "Image" should not hold the media "old.png"
 * Example #4: And the page builder component option "Logo" should hold the media "logo.svg"
 * Example #5: Then the page builder component option "Video" should not hold the media "intro.mp4"
 *
 */
Then(/^the page builder component option "([^"]*)" should( not)* hold the media "([^"]*)"$/, async function (label, notCase, name) {
  const fieldset = await mediaFieldset(this, label);
  const selection = fieldset.locator('[data-canvas-media-library-selection="true"]');
  await waitOrFail(this, selection.locator('article').filter({ hasText: name }).first(), notCase ? 'detached' : 'visible', waitBudget(this, 'page'), {
    message: notCase ? `The option "${label}" holds the media "${name}".` : `The option "${label}" does not hold the media "${name}".`,
    found: async () => `the option shows ${await regionText(selection)}`,
    hint: notCase ? 'remove it first with the option\'s "Remove" button.' : 'insert it first with the core pack\'s: When I insert the selected media',
  });
});

module.exports = { listPatterns };
