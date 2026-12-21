'use strict';

// The page builder of Drupal CMS (the Drupal Canvas module).
//
// Two kinds of step live here:
//   1. Editor steps that drive the page builder the way a site builder does:
//      open a page in the editor, browse the Library's Components and
//      Patterns tabs, insert an item, set an option in the component's
//      settings form, then publish through the editor's Review widget.
//   2. API steps that use the page builder's own authoring endpoints (the
//      ones the editor itself calls, under /canvas/api/v0/) to set up or read
//      state quickly: create a page, add a component to it, publish the
//      pending auto-saves, list the component library, delete a page.
//
// A "builder page" is a page made with the page builder (a `canvas_page`
// entity, listed under Content, Pages). Every API call runs inside the page
// (fetch with the session cookies and the CSRF token from /session/token), so
// a login step must come first.
//
// Up to 2.2.8 these phrases named the module ("a new Canvas page", "the
// Canvas Library"); the old phrases still work until 2.4.0, see
// ./drupal-cms-deprecated.js.

const { Given, When, Then } = require('./drupal-cms-deprecated').steps;
// Ids are made here, not in the page: the browser's crypto.randomUUID exists only in a secure context,
// and the site under test may be served over plain http (as it is in CI).
const { randomUUID } = require('crypto');
const {
  gotoUrl,
  smartSettle,
  waitBudget,
  eventually,
  ifShown,
  setChecked,
  typeLocator,
  isTimeout,
  OWN_LENGTH,
} = require('webship-js/tests/step-definitions/webship');
const {
  supplied,
  budget,
  navigate,
  assertPresence,
  fail,
} = require('@webship-js/drupal-core-steps/tests/step-definitions/drupal-helpers');
const {
  editorWait,
  inEditorTime,
  scopeOf,
  collapse,
  readTexts,
  regionText,
  press,
  waitOrFail,
} = require('./drupal-cms-helpers');

// The hint every API step gives when the site refuses the request.
const LOGIN_HINT = 'log in first as a user who may edit builder pages: Given I am a logged in user with the "admin" user';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Run a page builder API request inside the page, with the session cookies
 * and the CSRF token, and return `{ status, ok, data }` where `data` is the
 * parsed JSON (or the raw text when the body is not JSON).
 *
 * @param {import('playwright').Page} page
 * @param {string} path - Path under the site, e.g. `/canvas/api/v0/content/canvas_page`.
 * @param {{method?: string, body?: *}} [init]
 * @returns {Promise<{status: number, ok: boolean, data: *}>}
 */
async function canvasRequest(page, path, init = {}) {
  return page.evaluate(async ({ path, method, body }) => {
    const headers = { 'Content-Type': 'application/json' };
    if (method !== 'GET') {
      headers['X-CSRF-Token'] = await (await fetch('/session/token', { credentials: 'same-origin' })).text();
    }
    const response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let data = text;
    try { data = JSON.parse(text); } catch (e) { /* not JSON */ }
    return { status: response.status, ok: response.ok, data };
  }, { path, method: init.method || 'GET', body: init.body });
}

/**
 * What an API answer says, for the `Found:` line of a failure.
 *
 * @param {string} api - "the content API".
 * @param {{status: number, data: *}} result
 * @returns {string}
 */
function answered(api, result) {
  const body = typeof result.data === 'string' ? result.data : JSON.stringify(result.data);
  return `${api} answered ${result.status}${body ? `: ${collapse(body).slice(0, 300)}` : ''}`;
}

/**
 * List the builder pages the current user can see.
 *
 * @param {object} scope - The World (or, as before 2.3.0, the Page).
 * @returns {Promise<Array<{id: number, title: string, path: string}>>}
 */
async function listCanvasPages(scope) {
  const world = scopeOf(scope);
  const result = await canvasRequest(world.page, '/canvas/api/v0/content/canvas_page');
  if (!result.ok) {
    throw fail(world, { message: 'Could not list the builder pages.', cause: answered('the content API', result), hint: LOGIN_HINT });
  }
  return (result.data && result.data.data) || [];
}

/**
 * Pick a page by its title. A page renamed in the editor keeps its published
 * title until the change is published, and the list carries the new one as
 * `autoSaveLabel`: the published title wins, the pending one is accepted, so
 * a page an editor just named can be addressed by that name.
 *
 * @param {Array<{id: number, title: string, autoSaveLabel?: string|null}>} pages
 * @param {string} title
 * @returns {object|null}
 */
function matchCanvasPage(pages, title) {
  return pages.find((p) => p.title === title) || pages.find((p) => p.autoSaveLabel === title) || null;
}

/**
 * Resolve a builder page by its title.
 *
 * @param {object} world
 * @param {string} title
 * @returns {Promise<{id: number, title: string, path: string}|null>}
 */
async function findCanvasPage(world, title) {
  return matchCanvasPage(await listCanvasPages(world), title);
}

/**
 * Resolve a builder page by title, or fail with the titles that do exist.
 *
 * @param {object} world
 * @param {string} title
 * @returns {Promise<{id: number, title: string, path: string}>}
 */
async function requireCanvasPage(scope, title) {
  const world = scopeOf(scope);
  const pages = await listCanvasPages(world);
  const match = matchCanvasPage(pages, title);
  if (!match) {
    throw fail(world, {
      message: `No builder page titled "${title}" was found.`,
      cause: `the pages are: ${pages.map((p) => `"${p.title}"`).join(', ') || 'none'}`,
      hint: `create it first: Given a new builder page "${title}" at "/${title.toLowerCase().replace(/\W+/g, '-')}"`,
    });
  }
  return match;
}

/**
 * Read the component library and return the definition of a component by its
 * machine id (`sdc.mercury.heading`) or its visible name ("Heading").
 *
 * @param {object} world
 * @param {string} idOrName
 * @returns {Promise<{id: string, definition: object, available: string[]}>}
 */
async function findComponent(scope, idOrName) {
  const world = scopeOf(scope);
  const result = await canvasRequest(world.page, '/canvas/api/v0/config/component');
  if (!result.ok || typeof result.data !== 'object') {
    throw fail(world, { message: 'Could not read the page builder component library.', cause: answered('the component API', result), hint: LOGIN_HINT });
  }
  const entries = Array.isArray(result.data)
    ? result.data.map((d) => [d.id, d])
    : Object.entries(result.data);
  let found = entries.find(([id]) => id === idOrName);
  if (!found) found = entries.find(([, def]) => def && def.name === idOrName);
  return {
    id: found ? found[0] : null,
    definition: found ? found[1] : null,
    available: entries.map(([id, def]) => (def && def.name ? `${def.name} (${id})` : id)),
  };
}

/**
 * Resolve a component of the library, or fail with what the library lists.
 *
 * @param {object} world
 * @param {string} component
 * @returns {Promise<{id: string, definition: object}>}
 */
async function requireComponent(world, component) {
  const found = await findComponent(world, component);
  if (!found.id) {
    throw fail(world, {
      message: `The "${component}" component is not in the page builder component library.`,
      cause: `the library lists: ${found.available.slice(0, 40).join(', ')}`,
      hint: 'use the component\'s machine id or its name as the Library shows it: Then the page builder component library should list the "Heading" component',
    });
  }
  return found;
}

/**
 * Coerce a Gherkin table value to the type the component prop declares.
 *
 * @param {string} raw
 * @param {object|undefined} spec - The prop's entry in `propSources`.
 * @returns {*}
 */
function coerceInput(raw, spec) {
  const type = spec && spec.jsonSchema && spec.jsonSchema.type;
  if (type === 'boolean' || /^(true|false)$/i.test(raw)) return /^true$/i.test(raw);
  if ((type === 'number' || type === 'integer') && raw !== '' && !Number.isNaN(Number(raw))) return Number(raw);
  return raw;
}

/**
 * Build a component's model (the `resolved` values and their `source`
 * descriptors) from the library definition's defaults, overridden by the
 * inputs a step supplied.
 *
 * @param {object} definition - The component definition from the library.
 * @param {Object<string, string>} inputs - Prop name to value.
 * @returns {{resolved: object, source: object}}
 */
function buildModel(definition, inputs) {
  const resolved = {};
  const source = {};
  const specs = definition.propSources || {};
  for (const [prop, spec] of Object.entries(specs)) {
    const defaults = spec.default_values || {};
    const entry = { sourceType: spec.sourceType, expression: spec.expression };
    if (spec.sourceTypeSettings) entry.sourceTypeSettings = spec.sourceTypeSettings;
    if (defaults.source !== undefined) entry.value = defaults.source;
    if (defaults.resolved !== undefined) resolved[prop] = defaults.resolved;
    source[prop] = entry;
  }
  for (const [prop, raw] of Object.entries(inputs)) {
    const value = coerceInput(raw, specs[prop]);
    resolved[prop] = value;
    source[prop] = Object.assign(
      source[prop] || { sourceType: 'static:field_item:string', expression: 'ℹ︎string␟value' },
      { value: [{ value: typeof value === 'boolean' ? (value ? 1 : 0) : value }] }
    );
  }
  return { resolved, source };
}

/**
 * Read a Gherkin data table of `| prop | value |` rows into an object.
 *
 * @param {import('@cucumber/cucumber').DataTable|undefined} table
 * @returns {Object<string, string>}
 */
function tableInputs(table) {
  const inputs = {};
  if (table && typeof table.raw === 'function') {
    for (const [key, value] of table.raw()) inputs[key] = value;
  }
  return inputs;
}

/**
 * Read the layout of a builder page: its regions, its model and its pending
 * auto-saves, as the editor reads them.
 *
 * @param {object} world
 * @param {number} pageId
 * @returns {Promise<object>}
 */
async function readLayout(world, pageId) {
  const result = await canvasRequest(world.page, `/canvas/api/v0/layout/canvas_page/${pageId}`);
  if (!result.ok || !result.data || !Array.isArray(result.data.layout)) {
    throw fail(world, { message: `Could not read the layout of builder page ${pageId}.`, cause: answered('the layout API', result), hint: LOGIN_HINT });
  }
  return result.data;
}

/**
 * The main content region of a layout.
 *
 * @param {object} layout
 * @returns {object|null}
 */
function contentRegion(layout) {
  return (layout && Array.isArray(layout.layout) && layout.layout.find((r) => r.nodeType === 'region' && r.id === 'content')) || null;
}

/**
 * Post a layout back, which the page builder keeps as a pending auto-save.
 *
 * @param {object} world
 * @param {number} pageId
 * @param {object} data - The layout as readLayout returned it, changed.
 * @returns {Promise<void>}
 */
async function postLayout(world, pageId, data) {
  const post = await canvasRequest(world.page, `/canvas/api/v0/layout/canvas_page/${pageId}`, {
    method: 'POST',
    body: {
      layout: data.layout,
      model: data.model,
      autoSaves: data.autoSaves,
      clientInstanceId: randomUUID(),
      entity_form_fields: data.entity_form_fields,
    },
  });
  if (!post.ok) {
    throw fail(world, {
      message: `Could not save the layout of builder page ${pageId}.`,
      cause: answered('the layout API', post),
      hint: 'the page builder refuses a layout it cannot render: check the component and its options.',
    });
  }
}

/**
 * Append a component to the bottom of a builder page's content region by
 * posting the updated layout (which creates an auto-save).
 *
 * @param {object} world
 * @param {number} pageId
 * @param {string} componentId
 * @param {object} definition
 * @param {Object<string, string>} inputs
 * @returns {Promise<void>}
 */
async function appendComponent(world, pageId, componentId, definition, inputs) {
  const data = await readLayout(world, pageId);
  const content = contentRegion(data);
  if (!content) {
    throw fail(world, {
      message: 'The builder page has no main content region to add the component to.',
      cause: `the regions are: ${data.layout.map((r) => r.id).join(', ') || 'none'}`,
      hint: 'the page template of the theme names its regions differently; add the component in the editor instead.',
    });
  }
  const uuid = randomUUID();
  content.components.push({ uuid, nodeType: 'component', type: `${componentId}@${definition.version}`, name: null, slots: [] });
  data.model[uuid] = buildModel(definition, inputs);
  await postLayout(world, pageId, data);
}

/**
 * Empty the content region of an existing builder page and drop its pending
 * changes, so a scenario that creates a page starts from the same page each
 * run (a deleted page goes to the trash with its alias, so a recreate would
 * collide with it).
 *
 * @param {object} world
 * @param {number} pageId
 * @returns {Promise<boolean>} Whether components were removed.
 */
async function emptyCanvasPage(world, pageId) {
  const discard = await canvasRequest(world.page, `/canvas/api/v0/auto-saves/canvas_page/${pageId}`, { method: 'DELETE' });
  if (!discard.ok && discard.status !== 404) {
    throw fail(world, { message: `Could not discard the pending changes of builder page ${pageId}.`, cause: answered('the auto-save API', discard), hint: LOGIN_HINT });
  }
  const data = await readLayout(world, pageId);
  const content = contentRegion(data);
  if (!content || !Array.isArray(content.components) || content.components.length === 0) return false;
  content.components = [];
  await postLayout(world, pageId, data);
  return true;
}

/**
 * Create an empty, published builder page, or fail with the API's answer.
 *
 * @param {object} world
 * @param {string} title
 * @param {string} path
 * @returns {Promise<number>} The page id.
 */
async function createCanvasPage(world, title, path) {
  const created = await canvasRequest(world.page, '/canvas/api/v0/content/canvas_page', {
    method: 'POST',
    body: { title, status: true, path: { alias: path }, components: [] },
  });
  if (created.status !== 201) {
    throw fail(world, {
      message: `Could not create the "${title}" builder page.`,
      cause: answered('the content API', created),
      hint: `${LOGIN_HINT}; an alias a page in the trash still holds is refused: When I purge "${title}" from the builder pages trash`,
    });
  }
  return created.data.id;
}

/**
 * Publish every pending page builder change.
 *
 * @param {object} world
 * @returns {Promise<number>} How many items were pending.
 */
async function publishPending(scope) {
  const world = scopeOf(scope);
  // The auto-save lands a moment after the layout request returns: read the
  // pending list until it holds something.
  const read = () => canvasRequest(world.page, '/canvas/api/v0/auto-saves/pending');
  const held = (r) => Boolean(r && r.ok && r.data && r.data.data && Object.keys(r.data.data).length > 0);
  const result = await eventually(world, read, held, {
    timeout: waitBudget(world, 'step'),
    message: 'There are no pending page builder changes to publish.',
    found: (r) => (r && r.ok ? 'the pending list is empty' : answered('the auto-save API', r || { status: 0, data: '' })),
    hint: 'change a page first: When I add the "Heading" component to the bottom of the "Landing" builder page',
  });
  const pending = result.data.data;
  const publish = await canvasRequest(world.page, '/canvas/api/v0/auto-saves/publish', { method: 'POST', body: pending });
  if (!publish.ok) {
    throw fail(world, {
      message: 'Publishing the pending page builder changes failed.',
      cause: answered('the publish API', publish),
      hint: 'an alias a page in the trash still holds is refused: purge that page first, When I purge "Landing" from the builder pages trash',
    });
  }
  return Object.keys(pending).length;
}

/**
 * The Library button of the editor's side menu: the editor can be driven
 * once it is on screen.
 *
 * @param {import('playwright').Page} page
 * @returns {import('playwright').Locator}
 */
function libraryButton(page) {
  return page.getByTestId('canvas-side-menu').getByRole('button', { name: 'Library', exact: true });
}

/**
 * Make sure the Library panel of the editor is open. The side menu buttons
 * toggle, so an open panel is never clicked shut: the button says whether its
 * panel is open (`aria-pressed`, or the `data-state` of a toggle).
 *
 * @param {object} world
 * @returns {Promise<void>}
 */
async function openLibrary(scope) {
  const world = scopeOf(scope);
  const page = world.page;
  const button = libraryButton(page);
  await waitOrFail(world, button, 'visible', waitBudget(world, 'step'), {
    message: 'The page builder is not open.',
    hint: 'open a page first: When I open the "Home" builder page in the editor',
  });
  if (!(await isToggledOn(button))) await press(world, button, 'Library');
  await waitOrFail(world, page.getByTestId('canvas-library-components-tab-select'), 'visible', waitBudget(world, 'step'), {
    message: 'The Library panel of the page builder did not open.',
    found: () => regionText(page.getByTestId('canvas-primary-panel')),
    hint: 'the side menu of the page builder offers: Library, Layers, Code, Pages, Templates, Brand kit.',
  });
}

/**
 * Whether a toggle button of the editor's side menu is on (its panel open),
 * from what the button states about itself.
 *
 * @param {import('playwright').Locator} button
 * @returns {Promise<boolean>}
 */
async function isToggledOn(button) {
  const [pressed, state] = await Promise.all([button.getAttribute('aria-pressed'), button.getAttribute('data-state')]);
  return pressed === 'true' || state === 'on' || state === 'open' || state === 'active';
}

// ---------------------------------------------------------------------------
// API steps
// ---------------------------------------------------------------------------

/**
 * Create a published, empty builder page at a path, or reset the page that
 * already has that path (or title) to an empty, published state. Reusing the
 * existing entity keeps one stable alias: a deleted page goes to the trash
 * with its alias, so a recreate would collide with it. Needs a logged in user
 * who may create builder pages.
 *
 * Example #1: Given a new builder page "Landing" at "/landing"
 * Example #2: Given there is a new builder page "Team" at "/about/team"
 * Example #3: Given I have a new builder page "Pricing" at "/pricing"
 * Example #4: And we have a new builder page "Events" at "/events"
 * Example #5: And there is a new builder page "Support" at "/support"
 *
 */
Given(/^(?:there is |I have |we have )?a new builder page "([^"]*)" at "([^"]*)"$/, async function (title, path) {
  const pages = await listCanvasPages(this);
  const existing = pages.find((p) => p.path === path) || pages.find((p) => p.title === title);
  if (!existing) {
    await createCanvasPage(this, title, path);
    return;
  }
  if (await emptyCanvasPage(this, existing.id)) await publishPending(this);
});

/**
 * Create a published builder page holding one component, configured from a
 * data table of `| prop | value |` rows (prop names as in the component's
 * definition; "true"/"false" and numbers are coerced to the declared type).
 * The page is created empty, the component appended with the library
 * defaults plus the given values, and the result published, all through the
 * authoring API. Pass the component's machine id or its visible name. Without
 * a table (no trailing colon) the component keeps its library defaults.
 *
 * Example #1: When I create a builder page "Welcome" at "/welcome" with the "sdc.mercury.heading" component:
 * Example #2: And I create a builder page "Intro" at "/intro" with the "Heading" component:
 * Example #3: When we create a builder page "Quote" at "/quote" with the "Blockquote" component:
 * Example #4: And I create a builder page "Cards" at "/cards" with the "Card" component:
 * Example #5: When I create a builder page "Promo" at "/promo" with the "Hero CTA" component:
 *
 */
When(/^(?:I |we )*create a builder page "([^"]*)" at "([^"]*)" with the "([^"]*)" component:$/, async function (title, path, component, table) {
  await createCanvasPageWithComponent(this, title, path, component, table);
});

/**
 * Create a published builder page holding one component with its library
 * defaults (the table-less form of the step above).
 *
 * Example #1: When I create a builder page "Promo" at "/promo" with the "Hero CTA" component
 * Example #2: And I create a builder page "Buttons" at "/buttons" with the "Button" component
 * Example #3: When we create a builder page "Intro" at "/intro" with the "sdc.mercury.heading" component
 * Example #4: And we create a builder page "Quote" at "/quote" with the "Blockquote" component
 * Example #5: Given I create a builder page "Cards" at "/cards" with the "Card" component
 *
 */
When(/^(?:I |we )*create a builder page "([^"]*)" at "([^"]*)" with the "([^"]*)" component$/, async function (title, path, component) {
  await createCanvasPageWithComponent(this, title, path, component, undefined);
});

/**
 * Shared body of the two "create a builder page ... with the ... component"
 * steps (with and without a data table).
 */
async function createCanvasPageWithComponent(world, title, path, component, table) {
  const inputs = tableInputs(table);
  const found = await requireComponent(world, component);
  const pages = await listCanvasPages(world);
  const existing = pages.find((p) => p.path === path) || pages.find((p) => p.title === title);
  let pageId;
  if (existing) {
    pageId = existing.id;
    await emptyCanvasPage(world, pageId);
  } else {
    pageId = await createCanvasPage(world, title, path);
  }
  await appendComponent(world, pageId, found.id, found.definition, inputs);
  await publishPending(world);
}

/**
 * Append a component to the bottom of an existing builder page's content,
 * configured from a data table of `| prop | value |` rows, and publish the
 * page when the step says so. This performs through the authoring API the
 * same change the editor's drag and drop makes.
 *
 * Example #1: When I add the "Heading" component to the bottom of the "Landing" builder page and publish it:
 * Example #2: And I add the "sdc.mercury.text" component to the bottom of the "Landing" builder page:
 * Example #3: When we add the "Button" component to the bottom of the "Pricing" builder page and publish:
 * Example #4: And I add the "Blockquote" component to the bottom of the "Quote" builder page:
 * Example #5: When I add the "Hero CTA" component to the bottom of the "Home" builder page and publish it:
 *
 */
When(/^(?:I |we )*add the "([^"]*)" component to the bottom of the "([^"]*)" builder page( and publish(?: it)?)?:$/, async function (component, title, publishCase, table) {
  await addComponentToCanvasPage(this, component, title, publishCase, table);
});

/**
 * Append a component with its library defaults to the bottom of an existing
 * builder page (the table-less form of the step above), publishing when
 * asked.
 *
 * Example #1: When I add the "Text" component to the bottom of the "Landing" builder page
 * Example #2: And I add the "Heading" component to the bottom of the "Landing" builder page and publish it
 * Example #3: When we add the "Button" component to the bottom of the "Pricing" builder page and publish
 * Example #4: And we add the "Blockquote" component to the bottom of the "Quote" builder page
 * Example #5: Given I add the "Hero CTA" component to the bottom of the "Home" builder page and publish it
 *
 */
When(/^(?:I |we )*add the "([^"]*)" component to the bottom of the "([^"]*)" builder page( and publish(?: it)?)?$/, async function (component, title, publishCase) {
  await addComponentToCanvasPage(this, component, title, publishCase, undefined);
});

/**
 * Shared body of the two "add the ... component to the bottom of the ...
 * builder page" steps (with and without a data table).
 */
async function addComponentToCanvasPage(world, component, title, publishCase, table) {
  const inputs = tableInputs(table);
  const found = await requireComponent(world, component);
  const target = await requireCanvasPage(world, title);
  await appendComponent(world, target.id, found.id, found.definition, inputs);
  if (supplied(publishCase)) await publishPending(world);
}

/**
 * Publish every pending page builder change (the auto-saves the editor or the
 * API steps created) through the authoring API: deterministic and fast, with
 * no editor timing involved. When a page is open in the editor its
 * auto-saved layout is posted again first, so a change the editor is still
 * holding back is included.
 *
 * Example #1: When I publish the page builder changes
 * Example #2: And I publish the pending page builder changes
 * Example #3: When we publish the page builder changes
 * Example #4: And we publish the pending page builder changes
 * Example #5: Then I publish the page builder changes
 *
 */
When(/^(?:I |we )*publish the (?:pending )?page builder changes$/, async function () {
  const pageId = (this.page.url().match(/canvas_page\/(\d+)/) || [])[1];
  if (pageId) await postLayout(this, pageId, await readLayout(this, pageId));
  await publishPending(this);
});

/**
 * Delete a builder page by its title through the authoring API (the page
 * goes to the trash when the Trash module is enabled). Keeps a scenario that
 * creates pages repeatable.
 *
 * Example #1: When I delete the "Landing" builder page
 * Example #2: And I delete the "Pricing" builder page
 * Example #3: When we delete the "Team" builder page
 * Example #4: And we delete the "Events" builder page
 * Example #5: Then I delete the "Support" builder page
 *
 */
When(/^(?:I |we )*delete the "([^"]*)" builder page$/, async function (title) {
  const target = await requireCanvasPage(this, title);
  const result = await canvasRequest(this.page, `/canvas/api/v0/content/canvas_page/${target.id}`, { method: 'DELETE' });
  if (!result.ok) {
    throw fail(this, { message: `Could not delete the "${title}" builder page.`, cause: answered('the content API', result), hint: LOGIN_HINT });
  }
});

/**
 * Open a builder page on the public site by its title, resolving its path
 * through the authoring API, so a scenario does not have to repeat the alias.
 *
 * Example #1: When I visit the "Home" builder page
 * Example #2: And I go to the "Landing" builder page
 * Example #3: When we visit the "Pricing" builder page
 * Example #4: And we go to the "Team" builder page
 * Example #5: Then I visit the "Events" builder page
 *
 */
When(/^(?:I |we )*(?:visit|go to) the "([^"]*)" builder page$/, async function (title) {
  const target = await requireCanvasPage(this, title);
  await navigate(this, target.path || target.internalPath || `/page/${target.id}`);
});

/**
 * Assert a builder page with the given title exists, or does not, in the
 * authoring API's page list.
 *
 * Example #1: Then the "Home" builder page should exist
 * Example #2: And the "Landing" builder page should exist
 * Example #3: Then the "Old landing" builder page should not exist
 * Example #4: And the "Pricing" builder page should not exist
 * Example #5: Then the "Team" builder page should exist
 *
 */
Then(/^the "([^"]*)" builder page should( not)* exist$/, async function (title, notCase) {
  const pages = await listCanvasPages(this);
  const found = matchCanvasPage(pages, title);
  if (notCase ? !found : Boolean(found)) return;
  throw fail(this, {
    message: notCase ? `Expected no builder page titled "${title}".` : `Expected a builder page titled "${title}".`,
    cause: notCase ? `one exists at ${found.path || `/page/${found.id}`}` : `the pages are: ${pages.map((p) => `"${p.title}"`).join(', ') || 'none'}`,
    hint: notCase ? `delete it first: When I delete the "${title}" builder page` : `create it first: Given a new builder page "${title}" at "/${title.toLowerCase().replace(/\W+/g, '-')}"`,
  });
});

/**
 * Assert a component is, or is not, offered in the page builder's component
 * library, by machine id or visible name. The editor fills its Library from
 * the same endpoint queried here, so this checks what a site builder can
 * place without driving the editor.
 *
 * Example #1: Then the page builder component library should list the "Heading" component
 * Example #2: And the page builder component library should list the "sdc.mercury.text" component
 * Example #3: Then the page builder component library should not list the "Legacy slider" component
 * Example #4: And the page builder component library should list the "block.system_branding_block" component
 * Example #5: Then the page builder component library should not list the "sdc.old.banner" component
 *
 */
Then(/^the page builder component library should( not)* list the "([^"]*)" component$/, async function (notCase, component) {
  const found = await findComponent(this, component);
  if (notCase ? !found.id : Boolean(found.id)) return;
  throw fail(this, {
    message: notCase
      ? `The "${component}" component should not be in the page builder component library.`
      : `The "${component}" component is not in the page builder component library.`,
    cause: notCase ? `the library lists it as ${found.id}` : `the library lists: ${found.available.slice(0, 40).join(', ')}`,
    hint: notCase ? 'a component leaves the Library when its module or theme is uninstalled, or its component entity disabled.' : 'use the component\'s machine id or its name as the Library shows it.',
  });
});

// ---------------------------------------------------------------------------
// Editor steps
// ---------------------------------------------------------------------------

/**
 * Open a builder page in the page builder (`/canvas/editor/canvas_page/<id>`)
 * and wait until the editor can be driven, which is when its side menu's
 * "Library" button is on screen. The editor is a heavy React application: it
 * gets `editorWait` to boot (`DRUPAL_EDITOR_WAIT`, 90 seconds by default).
 * Resolves the page by title; log in first as a user who may edit builder
 * pages.
 *
 * Example #1: When I open the "Home" builder page in the editor
 * Example #2: And I open the "Landing" builder page in the editor
 * Example #3: When we open the "Pricing" builder page in the editor
 * Example #4: Given I open the "Team" builder page in the editor
 * Example #5: And we open the "Events" builder page in the editor
 *
 */
When(/^(?:I |we )*open the "([^"]*)" builder page in the editor$/, OWN_LENGTH, async function (title) {
  await inEditorTime(this, `Opening the "${title}" builder page in the editor`, async () => {
    const target = await requireCanvasPage(this, title);
    await gotoUrl(this.page, `${this.launchUrl.replace(/\/$/, '')}/canvas/editor/canvas_page/${target.id}`);
    await waitForEditor(this, `The page builder did not open the "${title}" builder page.`);
  });
});

/**
 * Wait until the editor can be driven (its Library button is on screen), for
 * `editorWait`, then let it settle; fail with what the page shows.
 *
 * @param {object} world
 * @param {string} message
 * @returns {Promise<void>}
 */
async function waitForEditor(world, message) {
  await waitOrFail(world, libraryButton(world.page), 'visible', editorWait(world), {
    message,
    found: async () => `after ${Math.round(editorWait(world) / 1000)} seconds the page shows ${await regionText(world.page.locator('body'))}`,
    hint: 'the editor needs JavaScript and a user who may edit builder pages; on a slow runner raise worldParameters.editorWait (DRUPAL_EDITOR_WAIT).',
  });
  await smartSettle(world.page, budget(world));
}

/**
 * Assert the page builder is, or is not, on screen, through its preview
 * frame.
 *
 * Example #1: Then I should see the page builder
 * Example #2: And we should see the page builder
 * Example #3: Then should see the page builder
 * Example #4: And I should not see the page builder
 * Example #5: Then we should not see the page builder
 *
 */
Then(/^(?:I |we )*should( not)* see the page builder$/, async function (notCase) {
  await assertPresence(
    this.page.getByTestId('canvas-editor-frame').first(),
    notCase,
    'the page builder\'s preview frame ([data-testid="canvas-editor-frame"])',
    { world: this, hint: notCase ? 'leave the editor first: When I visit the "Home" builder page' : 'open a page first: When I open the "Home" builder page in the editor' }
  );
});

/**
 * Open the "Components" or "Patterns" tab of the page builder's Library
 * panel, opening the panel first when it is closed (never toggling an open
 * panel shut), and wait for the tab's content to render. Open a page in the
 * editor first.
 *
 * Example #1: When I open the "Components" tab in the page builder Library
 * Example #2: And I open the "Patterns" tab in the page builder Library
 * Example #3: When we open the "Components" tab in the page builder Library
 * Example #4: Given I open the "Patterns" tab in the page builder Library
 * Example #5: And we open the "Patterns" tab in the page builder Library
 *
 */
When(/^(?:I |we )*open the "(Patterns|Components)" tab in the page builder Library$/, async function (tabName) {
  const key = tabName.toLowerCase();
  await openLibrary(this);
  await press(this, this.page.getByTestId(`canvas-library-${key}-tab-select`), `${tabName} tab`, {
    hint: 'open a page in the editor first: When I open the "Home" builder page in the editor',
  });
  const content = this.page.getByTestId(`canvas-library-${key}-tab-content`);
  const what = key === 'components'
    ? content.locator('[data-canvas-type="component"], [aria-roledescription="draggable"]').first()
    : content;
  await waitOrFail(this, what, 'visible', waitBudget(this, 'step'), {
    message: `The "${tabName}" tab of the page builder Library did not show its items.`,
    found: () => regionText(this.page.getByTestId('canvas-primary-panel')),
    hint: 'the Library lists what the site\'s components and patterns offer; a slow editor needs a larger worldParameters.timeouts.step (WEBSHIP_WAIT_STEP).',
  });
  await smartSettle(this.page, budget(this));
});

/**
 * An item of a Library tab by its visible label: its data attribute, or a
 * row whose whole text is the label.
 *
 * @param {import('playwright').Locator} panel
 * @param {string} label
 * @returns {import('playwright').Locator}
 */
function libraryItem(panel, label) {
  return panel.locator(`[data-canvas-name="${label.replace(/"/g, '\\"')}"]`)
    .or(panel.getByText(label, { exact: true }))
    .first();
}

/**
 * Assert the Library's "Components" or "Patterns" tab lists, or does not
 * list, an item by its visible label, read from the panel on screen (what the
 * site builder sees, not the API). Matches a whole line item exactly. Open
 * the tab first.
 *
 * Example #1: Then the page builder Library "Components" tab should list "Heading"
 * Example #2: And the page builder Library "Components" tab should list "Hero CTA"
 * Example #3: Then the page builder Library "Components" tab should not list "Legacy slider"
 * Example #4: And the page builder Library "Patterns" tab should list "Site header"
 * Example #5: Then the page builder Library "Patterns" tab should not list "Old footer"
 *
 */
Then(/^the page builder Library "(Patterns|Components)" tab should( not)* list "([^"]*)"$/, async function (tabName, notCase, label) {
  const panel = this.page.getByTestId(`canvas-library-${tabName.toLowerCase()}-tab-content`).first();
  await waitOrFail(this, panel, 'visible', waitBudget(this, 'step'), {
    message: `Could not read the "${tabName}" tab of the page builder Library.`,
    hint: `open that tab first: When I open the "${tabName}" tab in the page builder Library`,
  });
  await waitOrFail(this, libraryItem(panel, label), notCase ? 'detached' : 'attached', waitBudget(this, 'step'), {
    message: notCase
      ? `The "${tabName}" tab of the page builder Library should not list "${label}".`
      : `The "${tabName}" tab of the page builder Library should list "${label}".`,
    found: async () => `the tab lists: ${(await readTexts(panel)).join(' ').split(/\s{2,}|\n/).join(', ') || 'nothing'}`,
    hint: 'use the item\'s label exactly as the Library shows it, letter case and spacing included; narrow a long list with: When I filter the page builder Library by "Heading"',
  });
});

/**
 * Insert a component or pattern from the open Library tab into the page in
 * the editor, the way a site builder does: right-click its row and choose
 * "Insert". The inserted item becomes selected, so the editor URL gains a new
 * `/component/<uuid>`, which the step waits for to confirm the insert.
 * Inserting twice lands two independent copies. Open the matching Library
 * tab first and use the item's visible label.
 *
 * Example #1: When I insert the "Heading" component from the page builder Library
 * Example #2: And I insert the "Text" component from the page builder Library
 * Example #3: When we insert the "Hero CTA" component from the page builder Library
 * Example #4: And I insert the "Site header" pattern from the page builder Library
 * Example #5: When we insert the "Counters" pattern from the page builder Library
 *
 */
When(/^(?:I |we )*insert the "([^"]*)" (component|pattern) from the page builder Library$/, async function (label, kind) {
  const tab = kind === 'component' ? 'Components' : 'Patterns';
  const uuidOf = (url) => (String(url).match(/\/component\/([0-9a-f-]+)/i) || [])[1] || null;
  const before = uuidOf(this.page.url());
  const panel = this.page.getByTestId(`canvas-library-${tab.toLowerCase()}-tab-content`);
  const row = libraryItem(panel, label);
  await waitOrFail(this, row, 'visible', waitBudget(this, 'step'), {
    message: `The "${tab}" tab of the page builder Library shows no "${label}".`,
    found: () => regionText(panel),
    hint: `open that tab first, When I open the "${tab}" tab in the page builder Library, and use the label as the Library shows it.`,
  });
  await row.scrollIntoViewIfNeeded({ timeout: waitBudget(this, 'lookup') });
  await press(this, row, label, { button: 'right', hint: 'right-clicking a Library item opens its menu; wait for the Library to load first.' });
  await press(this, this.page.getByRole('menuitem', { name: 'Insert' }), 'Insert', {
    hint: `the menu of a Library item offers "Insert"; open the "${tab}" tab first.`,
  });
  try {
    await this.page.waitForURL((url) => {
      const uuid = uuidOf(url);
      return Boolean(uuid && uuid !== before);
    }, { timeout: waitBudget(this, 'step') });
  } catch (error) {
    if (!isTimeout(error)) throw fail(this, { message: `Could not insert the "${label}" ${kind}.`, cause: error, hint: 'the page closed or navigated away during the insert.' });
    throw fail(this, {
      message: `The "${label}" ${kind} was not inserted: the editor selected no new component.`,
      cause: `the editor stays on ${this.page.url()}`,
      hint: 'an item the page cannot hold here is refused; select the region or the slot to insert into first.',
    });
  }
  await smartSettle(this.page, budget(this));
});

/**
 * The component settings form of the editor, where the options of the
 * selected component are set.
 *
 * @param {import('playwright').Page} page
 * @returns {import('playwright').Locator}
 */
function componentForm(page) {
  return page.locator('[data-testid^="canvas-component-form-"]').first();
}

/**
 * Set an option of the component selected in the editor, by the visible
 * label of its settings field, the way a site builder does: type into a text
 * field (key by key, then leave it, so the editor auto-saves), choose the
 * option of a list by its text or value, tick a checkbox ("true", "on",
 * "yes", "1") or a radio button. Scoped to the component settings form, so a
 * same-named page field is never hit.
 *
 * Example #1: When I set the page builder component option "Heading" to "Welcome"
 * Example #2: And I set the page builder component option "Heading level" to "3"
 * Example #3: When we set the page builder component option "Text alignment" to "Center"
 * Example #4: And I set the page builder component option "Background color" to "Primary"
 * Example #5: When I set the page builder component option "Text" to "Read on"
 *
 */
When(/^(?:I |we )*set the page builder component option "([^"]*)" to "([^"]*)"$/, async function (label, value) {
  const form = componentForm(this.page);
  await waitOrFail(this, form, 'visible', waitBudget(this, 'step'), {
    message: `There is no component settings form to set "${label}" in.`,
    hint: 'select a component first: When I select the "Heading" component in the page builder Layers',
  });
  const field = form.getByLabel(label, { exact: true });
  await waitOrFail(this, field.first(), 'attached', waitBudget(this, 'step'), {
    message: `The selected component has no option labelled "${label}".`,
    found: async () => `the options are: ${(await readTexts(form.locator('label'))).join(', ') || 'none'}`,
    hint: 'use the label the settings form shows, letter case included.',
  });
  const kind = await field.first().evaluate((el) => `${el.tagName.toLowerCase()}:${el.type || ''}`);
  if (kind.startsWith('select:')) {
    await chooseListOption(this, field.first(), label, value);
  } else if (kind === 'input:checkbox') {
    await setChecked(field.first(), value === '1' || /^(true|on|yes|checked)$/i.test(value), { timeout: waitBudget(this, 'lookup') });
  } else if (kind === 'input:radio') {
    await setChecked(field.first(), true, { timeout: waitBudget(this, 'lookup') });
  } else {
    // The settings form is a React form: typed key by key, then left, so the
    // editor takes the value and auto-saves it.
    await typeLocator(this.page, field, value, { world: this, name: label, leave: 'Tab' });
  }
  await smartSettle(this.page, budget(this));
});

/**
 * Choose an option of a list by its text, then by its value; on a miss, fail
 * with the options the list offers.
 *
 * @param {object} world
 * @param {import('playwright').Locator} select
 * @param {string} label
 * @param {string} value
 * @returns {Promise<void>}
 */
async function chooseListOption(world, select, label, value) {
  const options = await select.locator('option').evaluateAll((list) => list.map((o) => ({ text: o.text.trim(), value: o.value })));
  const option = options.find((o) => o.text === value) || options.find((o) => o.value === value);
  if (!option) {
    throw fail(world, {
      message: `The option "${label}" offers no "${value}".`,
      cause: `it offers ${options.map((o) => `"${o.text}"`).join(', ') || 'nothing'}`,
      hint: 'use the text of a choice as the list shows it, letter case included.',
    });
  }
  await select.selectOption(option.value, { timeout: waitBudget(world, 'lookup') });
}

/**
 * Publish the pending changes through the editor's own Review widget, the
 * way a site builder ships a page: open the top bar's "Review N change(s)"
 * button, "Select all", then "Publish N selected", and wait until the widget
 * reads "No changes" again. The review list is site-wide, so drive this right
 * after changing the page under test. Make at least one change first.
 *
 * Example #1: When I publish the page builder changes through the editor
 * Example #2: And I publish the page builder changes through the editor
 * Example #3: When we publish the page builder changes through the editor
 * Example #4: And we publish the page builder changes through the editor
 * Example #5: Then I publish the page builder changes through the editor
 *
 */
When(/^(?:I |we )*publish the page builder changes through the editor$/, OWN_LENGTH, async function () {
  await inEditorTime(this, 'Publishing the page builder changes through the editor', async () => {
    await startPublish(this);
    // The publish ends in one of two ways: the widget reads "No changes"
    // again, or it stays open and names what was refused.
    const review = this.page.getByTestId('canvas-publish-review');
    const content = this.page.getByTestId('canvas-publish-reviews-content');
    const published = review.filter({ hasText: /no changes/i });
    const refused = content.filter({ hasText: /\b\d+ Errors?\b/ });
    await waitOrFail(this, published.or(refused).first(), 'visible', editorWait(this), {
      message: 'The page builder did not finish publishing the changes.',
      found: async () => `the review button reads ${await regionText(review)}`,
      hint: 'a large site publishes slowly: raise worldParameters.editorWait (DRUPAL_EDITOR_WAIT).',
    });
    if (await refused.count()) {
      const text = collapse((await readTexts(content)).join(' '))
        .replace(/^Unpublished changes\s*Select All\s*/i, '')
        .replace(/\s*\d+ of \d+ changes selected.*$/i, '');
      throw fail(this, {
        message: 'The page builder refused to publish the changes.',
        cause: `the Review widget reports: ${text}`,
        hint: 'a URL alias "already in use" is often held by a page in the trash: When I purge "Landing" from the builder pages trash, then enter the alias again.',
      });
    }
    await smartSettle(this.page, budget(this));
  });
});

/**
 * Open the Review widget of the top bar, select every pending change and
 * press "Publish N selected": the start of a publish through the editor.
 *
 * @param {object} world
 * @returns {Promise<void>}
 */
async function startPublish(world) {
  const page = world.page;
  const review = page.getByTestId('canvas-publish-review');
  await waitOrFail(world, review.filter({ hasNotText: /no changes/i }), 'visible', waitBudget(world, 'step'), {
    message: 'There are no pending page builder changes to publish.',
    found: async () => `the review button reads ${await regionText(review)}`,
    hint: 'open a page in the editor and change it first: When I set the page builder component option "Heading" to "Welcome"',
  });
  const content = page.getByTestId('canvas-publish-reviews-content');
  if (!(await content.isVisible())) await press(world, review, 'Review changes');
  // "Select all" is there when the list holds more than what is selected.
  const selectAll = page.getByTestId('canvas-publish-review-select-all')
    .or(page.getByRole('checkbox', { name: /select all/i }))
    .first();
  await ifShown(selectAll, world, (box) => setChecked(box, true, { timeout: waitBudget(world, 'lookup') }));
  await press(world, page.getByRole('button', { name: /^Publish (\d+ )?(selected|all|changes?)$/i }).first(), 'Publish selected', {
    hint: 'the Review widget publishes the changes that are selected: select at least one.',
  });
}

// ---------------------------------------------------------------------------
// Library search and component counts
// ---------------------------------------------------------------------------

/**
 * Narrow the open Library tab with its search box, the way a site builder
 * finds a component in a long list; the list then shows only the matching
 * items, which "the page builder Library ... tab should list" reads. Clear it
 * with an empty text.
 *
 * Example #1: When I filter the page builder Library by "Heading"
 * Example #2: And I filter the page builder Library by "Hero"
 * Example #3: When we filter the page builder Library by "Text"
 * Example #4: And I search the page builder Library for "Card"
 * Example #5: When I filter the page builder Library by ""
 *
 */
When(/^(?:I |we )*(?:filter|search) the page builder Library (?:by|for) "([^"]*)"$/, async function (text) {
  const panel = this.page.getByTestId('canvas-primary-panel');
  const box = panel.getByRole('searchbox')
    .or(panel.locator('input[type="search"], input[placeholder*="earch" i]'))
    .first();
  await waitOrFail(this, box, 'visible', waitBudget(this, 'step'), {
    message: 'The page builder Library shows no search box.',
    hint: 'open a Library tab first: When I open the "Components" tab in the page builder Library',
  });
  await typeLocator(this.page, box, text, { world: this, name: 'the Library search box' });
  await smartSettle(this.page, budget(this));
});

/**
 * Assert how many components a builder page holds in its content region,
 * through the layout API (the published layout plus any pending change),
 * which is the cheap check after an insert or a publish.
 *
 * Example #1: Then the "Landing" builder page should have 1 component
 * Example #2: And the "Landing" builder page should have 2 components
 * Example #3: Then the "Home" builder page should have at least 1 component
 * Example #4: And the "API page" builder page should have at least 2 components
 * Example #5: Then the "Empty page" builder page should have 0 components
 *
 */
Then(/^the "([^"]*)" builder page should have (at least )?(\d+) components?$/, async function (title, atLeast, expected) {
  const target = await requireCanvasPage(this, title);
  const want = parseInt(expected, 10);
  const count = (layout) => {
    const content = contentRegion(layout);
    return content && Array.isArray(content.components) ? content.components.length : 0;
  };
  // A change of the editor reaches the layout a moment after its auto-save.
  await eventually(this, () => readLayout(this, target.id), (layout) => (atLeast ? count(layout) >= want : count(layout) === want), {
    message: `Expected the "${title}" builder page to have ${atLeast ? 'at least ' : ''}${want} component(s).`,
    found: (layout) => `its content region holds ${layout ? count(layout) : 'nothing readable'}`,
    hint: `add one: When I add the "Heading" component to the bottom of the "${title}" builder page`,
  });
});

// The helpers the other page builder step files of this pack share.
module.exports = {
  canvasRequest,
  listCanvasPages,
  findCanvasPage,
  requireCanvasPage,
  findComponent,
  publishPending,
  openLibrary,
  libraryButton,
  isToggledOn,
  waitForEditor,
  startPublish,
};
