'use strict';

// Steps for what Drupal CMS puts in front of a visitor and an editor that a
// plain core site does not: the cookie consent dialog (the Klaro module its
// base recipe installs) and the "resume your draft?" dialog of the Autosave
// Form module on a node form that was left mid-edit.

const { Given, When, Then, Before } = require('@cucumber/cucumber');
const {
  gotoUrl,
  waitForPageLoad,
  waitBudget,
  eventually,
  setChecked,
  clickLocator,
  onNewPage,
} = require('webship-js/tests/step-definitions/webship');
const {
  budget,
  navigate,
  waitForState,
  assertPresence,
  fail,
} = require('@webship-js/drupal-core-steps/tests/step-definitions/drupal-helpers');
const { regionText, press, waitOrFail } = require('./drupal-cms-helpers');

// Klaro's notice wraps its buttons in `.cn-ok`: the targets are the buttons
// themselves ("Accept" is the success button that is not the decline one).
const CONSENT = {
  dialog: '.klaro .cookie-modal, .klaro .cookie-notice, .klaro .cm-modal, .klaro [role="dialog"]',
  accept: '.klaro button.cm-btn-accept-all, .klaro button.cm-btn-accept, .klaro button.cm-btn-success:not(.cn-decline):not(.cm-btn-danger)',
  decline: '.klaro button.cn-decline, .klaro button.cm-btn-decline, .klaro button.cm-btn-danger',
  // The notice ("Use of personal data and cookies", with Customize, Decline
  // and Accept) and the settings the visitor opens from it or from the
  // "My privacy settings" link of the footer menu.
  notice: '.klaro .cookie-notice',
  settings: '.klaro .cookie-modal',
  customize: '.klaro .cookie-notice .cn-learn-more',
  reopen: '[rel~="open-consent-manager"]',
  save: '.klaro .cookie-modal button.cm-btn-accept',
};

// The "resume your draft?" dialog of the Autosave Form module, and its button
// that throws the draft away.
const AUTOSAVE_DIALOG = '.ui-dialog.autosave-dialog, .ui-dialog:has(.autosave-form-dialog), .ui-dialog:has-text("resume")';
const AUTOSAVE_REJECT = /^(No|Discard|Reject)\b/;

const KLARO_SETTINGS_PATH = '/admin/config/user-interface/klaro';
const KLARO_SERVICES_PATH = '/admin/config/user-interface/klaro/services';
const CONSENT_ADMIN_HINT = 'log in first as a user who may administer the consent manager: Given I am a logged in user with the "admin" user';

/**
 * The consents Klaro stored for the visitor, read from its cookie (named
 * "klaro" on Drupal CMS; `worldParameters.consentCookieName` for a site that
 * renamed it), or null when the visitor has not answered yet.
 *
 * @param {object} world
 * @returns {Promise<Object<string, boolean>|null>}
 */
async function storedConsent(world) {
  const name = (world.parameters && world.parameters.consentCookieName) || 'klaro';
  const cookies = await world.context.cookies();
  const cookie = cookies.find((c) => c.name === name);
  if (!cookie) return null;
  try {
    return JSON.parse(decodeURIComponent(cookie.value));
  } catch (e) {
    return null;
  }
}

/**
 * Describe a stored consent for a failure message.
 *
 * @param {Object<string, boolean>|null} consent
 * @returns {string}
 */
function describeConsent(consent) {
  if (!consent) return 'no consent is stored (the visitor has not answered)';
  return `the stored consent is ${Object.entries(consent).map(([k, v]) => `${k}: ${v ? 'given' : 'refused'}`).join(', ')}`;
}

// ---------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------

/**
 * Accept the cookie consent before every scenario, by pre-seeding the
 * consent Klaro stores, so the dialog never covers what a scenario clicks.
 * `worldParameters.acceptCookieConsent: false` (KEEP_COOKIE_CONSENT=1)
 * keeps the dialog, for the scenarios about it.
 */
Before(async function () {
  if (!this.parameters || this.parameters.acceptCookieConsent === false) return;
  if (!this.context || !this.launchUrl) return;
  let url;
  try {
    url = new URL(this.launchUrl).origin;
  } catch (e) {
    return; // A launch URL without a host: nothing to pre-accept.
  }
  // Klaro keeps the consents in a cookie named "klaro" (Drupal CMS's
  // configuration); a stored consent, whatever it says, counts as "the
  // visitor answered", so the notice stays away. Every service is accepted.
  await this.context.addCookies([{
    name: 'klaro',
    value: encodeURIComponent(JSON.stringify({ klaro: true, cms: true, matomo: true, ga: true, gtm: true })),
    url,
  }]);
});

/**
 * Throw away the draft the Autosave Form module offers to resume on a node
 * form that an earlier scenario left mid-edit, whenever its dialog stands in
 * the way of an action: Playwright runs this handler when the dialog shows
 * before a click or a fill, the way a person closes it first. Registered on
 * every page the World opens.
 */
onNewPage(async (world, page) => {
  await page.addLocatorHandler(page.locator(AUTOSAVE_DIALOG).first(), async (dialog) => {
    await clickLocator(page, dialog.getByRole('button', { name: AUTOSAVE_REJECT }).first(), 'the "No" button of the resume-draft dialog', { world });
  });
});

// ---------------------------------------------------------------------------
// Cookie consent
// ---------------------------------------------------------------------------

/**
 * Assert the cookie consent dialog (Klaro) is, or is not, shown on the page.
 * The suite accepts the consent before every scenario by default; set
 * `worldParameters.acceptCookieConsent` to false (KEEP_COOKIE_CONSENT=1) to
 * see the dialog and test it.
 *
 * Example #1: Then I should see the cookie consent dialog
 * Example #2: And I should see the cookie consent dialog
 * Example #3: Then I should not see the cookie consent dialog
 * Example #4: And we should not see the cookie consent dialog
 * Example #5: Then I should see the cookie consent banner
 *
 */
Then(/^(?:I |we )*should( not)* see the cookie consent (?:dialog|banner|notice)$/, async function (notCase) {
  await assertPresence(this.page.locator(CONSENT.dialog).first(), notCase, 'the cookie consent dialog (".klaro")', {
    world: this,
    hint: notCase
      ? 'answer it first: When I accept the cookie consent'
      : 'the suite accepts the consent before every scenario: set KEEP_COOKIE_CONSENT=1, or Given the cookie consent is not given yet',
  });
});

/**
 * Accept, or decline, the cookie consent dialog through its own buttons,
 * which stores the choice the way a visitor's click would.
 *
 * Example #1: When I accept the cookie consent
 * Example #2: And I accept the cookie consent
 * Example #3: When I decline the cookie consent
 * Example #4: And we decline the cookie consent
 * Example #5: When I accept all cookies
 *
 */
When(/^(?:I |we )*(accept|decline) (?:the cookie consent|all cookies)$/, async function (choice) {
  const button = this.page.locator(choice === 'accept' ? CONSENT.accept : CONSENT.decline).first();
  await waitForState(button, 'visible', `Expected the cookie consent dialog with its "${choice}" button.`, {
    world: this,
    hint: 'the suite accepts the consent before every scenario: Given the cookie consent is not given yet',
  });
  await press(this, button, choice === 'accept' ? 'Accept' : 'Decline');
  await waitForState(this.page.locator(CONSENT.notice).first(), 'hidden', 'Expected the cookie consent notice to close after the answer.', {
    world: this,
    hint: 'the consent manager closes its notice once the visitor answered; a script error of the page keeps it open.',
  });
  await waitForPageLoad(this.page, budget(this));
});

/**
 * Forget the stored cookie consent and load the page again, so the dialog
 * shows again for the scenarios about it (the suite pre-accepts it
 * otherwise).
 *
 * Example #1: Given the cookie consent is not given yet
 * Example #2: Given the cookie consent was not given yet
 * Example #3: Given the cookie consent is reset
 * Example #4: And the cookie consent is not given yet
 * Example #5: Given the cookie consent has been reset
 *
 */
Given(/^the cookie consent (?:is|was|has been) (?:not given yet|reset)$/, async function () {
  // Drop the consent cookie (and anything Klaro may keep in storage), then
  // load the page again so the notice renders.
  const cookies = await this.context.cookies();
  const kept = cookies.filter((c) => !/klaro/i.test(c.name));
  if (kept.length !== cookies.length) {
    await this.context.clearCookies();
    if (kept.length) await this.context.addCookies(kept);
  }
  if (!/^https?:/.test(this.page.url())) return;
  await this.page.evaluate(() => {
    try { window.localStorage.removeItem('klaro'); } catch (e) { /* storage may be unavailable */ }
  });
  await gotoUrl(this.page, this.page.url());
  await waitForPageLoad(this.page, budget(this));
});

// ---------------------------------------------------------------------------
// The consent settings of the visitor
// ---------------------------------------------------------------------------

/**
 * Open the consent settings, the dialog that lists the services by purpose
 * with a switch each: through "Customize" while the notice is on screen, or
 * through the "My privacy settings" link (`rel="open-consent-manager"`) once
 * the visitor has answered.
 *
 * Example #1: When I open the consent settings
 * Example #2: And I open the consent settings
 * Example #3: When we open the consent settings
 * Example #4: And we open the privacy settings
 * Example #5: When I open my privacy settings
 *
 */
When(/^(?:I |we )*open (?:the consent settings|the privacy settings|my privacy settings|our privacy settings)$/, async function () {
  const settings = this.page.locator(CONSENT.settings).first();
  const customize = this.page.locator(CONSENT.customize).first();
  const reopen = this.page.locator(CONSENT.reopen).first();
  // Wait for one of the three, then decide from what the page shows.
  await waitOrFail(this, settings.or(customize).or(reopen).first(), 'visible', waitBudget(this, 'step'), {
    message: 'The page offers no way to open the consent settings.',
    found: 'neither the notice\'s "Customize" link nor a "My privacy settings" link',
    hint: 'the consent manager must not be silent (Then the consent dialog mode should not be "silent"), and the footer menu must keep its "My privacy settings" link.',
  });
  if (!(await settings.isVisible())) {
    await press(this, (await customize.isVisible()) ? customize : reopen, 'Customize');
  }
  await waitForState(settings, 'visible', 'Expected the consent settings to open.', {
    world: this,
    hint: 'the consent manager opens its settings from "Customize" or "My privacy settings".',
  });
});

/**
 * In the open consent settings, allow or refuse a service, by the name the
 * dialog shows ("Matomo") or its machine name ("matomo"). Services are
 * grouped by purpose and the groups start folded, so the step unfolds the
 * group first. A required service cannot be refused. Save afterwards with
 * "I save the consent settings".
 *
 * Example #1: When I allow the "Matomo" service in the consent settings
 * Example #2: And I refuse the "Matomo" service in the consent settings
 * Example #3: When we allow the "YouTube" service in the consent settings
 * Example #4: And we refuse the "Google Analytics" service in the consent settings
 * Example #5: When I allow the "matomo" service in the consent settings
 *
 */
When(/^(?:I |we )*(allow|refuse) the "([^"]*)" service in the consent settings$/, async function (choice, service) {
  const settings = this.page.locator(CONSENT.settings).first();
  await waitForState(settings, 'visible', 'Expected the consent settings to be open.', {
    world: this,
    hint: 'open them first: When I open the consent settings',
  });
  const found = await settings.evaluate((root, wanted) => {
    const key = wanted.trim().toLowerCase();
    const items = [...root.querySelectorAll('li.cm-service')].map((li) => {
      const input = li.querySelector('input.cm-list-input');
      const title = li.querySelector('.cm-list-title');
      return { id: input ? input.id : '', name: title ? title.textContent.trim() : '', disabled: Boolean(input && input.disabled) };
    });
    const match = items.find((i) => i.name.toLowerCase() === key) || items.find((i) => i.id.replace(/^service-item-/, '').toLowerCase() === key);
    return { match: match || null, names: items.map((i) => i.name) };
  }, service);
  if (!found.match) {
    throw fail(this, {
      message: `The consent settings list no "${service}" service.`,
      cause: `the services are: ${found.names.join(', ') || 'none'}`,
      hint: 'a service shows here once it is enabled in the consent manager (Configuration, User interface, Klaro!).',
    });
  }
  if (found.match.disabled) {
    throw fail(this, {
      message: `The "${found.match.name}" service is always required, so the visitor cannot ${choice} it.`,
      hint: 'a required service is always on; test an optional one, such as "Matomo".',
    });
  }
  const input = settings.locator(`[id="${found.match.id}"]`);
  const label = settings.locator(`label[for="${found.match.id}"]`);
  // The settings are open (waited for above): a folded purpose hides its services.
  if (!(await label.isVisible())) {
    await press(this, settings.locator(`li.cm-purpose:has([id="${found.match.id}"]) .cm-caret a`).first(), `the purpose of "${found.match.name}"`);
    await waitForState(label, 'visible', `Expected the "${found.match.name}" service to show after unfolding its purpose.`, {
      world: this,
      hint: 'the consent settings group the services by purpose.',
    });
  }
  try {
    await setChecked(input, choice === 'allow', { timeout: waitBudget(this, 'lookup') });
  } catch (error) {
    throw fail(this, {
      message: `The "${found.match.name}" service did not switch ${choice === 'allow' ? 'on' : 'off'} in the consent settings.`,
      cause: error,
      hint: 'the switch is the label of the service; a script error of the page keeps it as it was.',
    });
  }
});

/**
 * Save the choices made in the consent settings ("Accept selected"), which
 * stores them and closes the dialog.
 *
 * Example #1: When I save the consent settings
 * Example #2: And I save the consent settings
 * Example #3: When we save the consent settings
 * Example #4: And we save the privacy settings
 * Example #5: When I save my privacy settings
 *
 */
When(/^(?:I |we )*save (?:the consent settings|the privacy settings|my privacy settings|our privacy settings)$/, async function () {
  const save = this.page.locator(CONSENT.save).first();
  await waitForState(save, 'visible', 'Expected the consent settings with their "Accept selected" button.', {
    world: this,
    hint: 'open them first: When I open the consent settings',
  });
  await press(this, save, 'Accept selected');
  await waitForState(this.page.locator(CONSENT.settings).first(), 'hidden', 'Expected the consent settings to close after saving.', {
    world: this,
    hint: 'the consent manager closes its settings once they are saved; a script error of the page keeps them open.',
  });
  await waitForPageLoad(this.page, budget(this));
});

/**
 * Assert what the consent manager stored for a service, by its machine name
 * ("matomo", "ga", "youtube"): given, or not. "Not given" holds both when
 * the visitor refused the service and when nothing is stored yet. This reads
 * the stored consent itself, which is what makes "Accept", "Decline" and a
 * saved selection tell apart.
 *
 * Example #1: Then the consent for the "matomo" service should be given
 * Example #2: And the consent for the "matomo" service should not be given
 * Example #3: Then the consent for the "klaro" service should be given
 * Example #4: And the consent for the "youtube" service should not be given
 * Example #5: Then the consent for the "cms" service should be given
 *
 */
Then(/^the consent for the "([^"]*)" service should( not)* be given$/, async function (service, notCase) {
  const key = service.trim();
  const want = !notCase;
  // The consent manager writes its cookie right after the click.
  await eventually(this, () => storedConsent(this), (consent) => Boolean(consent && consent[key]) === want, {
    timeout: waitBudget(this, 'lookup'),
    message: want ? `Expected the consent for the "${key}" service to be given.` : `Expected the consent for the "${key}" service not to be given.`,
    found: describeConsent,
    hint: 'use the machine name of the service, as the consent manager lists it (Configuration, User interface, Klaro!, Manage).',
  });
});

/**
 * Assert the consent manager stored, or did not store, an answer for the
 * visitor at all: after "Accept", "Decline" or a saved selection one is
 * stored and the notice stays away; before that, none is.
 *
 * Example #1: Then the cookie consent should be stored
 * Example #2: And the cookie consent should be stored
 * Example #3: Then the cookie consent should not be stored
 * Example #4: And the cookie consent should not be stored
 * Example #5: Then the visitor's cookie consent should be stored
 *
 */
Then(/^the (?:visitor's )?cookie consent should( not)* be stored$/, async function (notCase) {
  await eventually(this, () => storedConsent(this), (consent) => (notCase ? !consent : Boolean(consent)), {
    timeout: waitBudget(this, 'lookup'),
    message: notCase ? 'Expected no stored cookie consent.' : 'Expected a stored cookie consent.',
    found: describeConsent,
    hint: notCase ? 'forget it first: Given the cookie consent is not given yet' : 'answer the dialog first: When I accept the cookie consent',
  });
});

// ---------------------------------------------------------------------------
// The privacy settings of the site (the consent manager's administration)
// ---------------------------------------------------------------------------

/**
 * Read the dialog modes of the consent manager's settings form.
 *
 * @param {object} world
 * @returns {Promise<Array<{value: string, label: string, checked: boolean}>>}
 */
async function readDialogModes(world) {
  await navigate(world, KLARO_SETTINGS_PATH);
  const radios = world.page.locator('input[name="dialog_mode"]');
  await waitOrFail(world, radios.first(), 'attached', waitBudget(world, 'step'), {
    message: 'The settings of the consent manager did not open.',
    found: async () => `the page shows ${await regionText(world.page.locator('h1').first())}`,
    hint: `${CONSENT_ADMIN_HINT}; the klaro module must be installed.`,
  });
  return radios.evaluateAll((inputs) => inputs.map((input) => ({
    value: input.value,
    label: ((input.labels && input.labels[0] && input.labels[0].textContent) || '').replace(/\s+/g, ' ').trim(),
    checked: input.checked,
  })));
}

/**
 * Find a dialog mode by its machine name ("silent", "notice",
 * "notice_modal", "manager") or the start of its label ("Notice dialog"),
 * or fail with the modes there are.
 *
 * @param {object} world
 * @param {Array<{value: string, label: string, checked: boolean}>} modes
 * @param {string} wanted
 * @returns {{value: string, label: string, checked: boolean}}
 */
function requireDialogMode(world, modes, wanted) {
  const key = wanted.trim().toLowerCase();
  const mode = modes.find((m) => m.value.toLowerCase() === key)
    || modes.find((m) => m.label.toLowerCase() === key)
    || modes.find((m) => m.label.toLowerCase().startsWith(key));
  if (!mode) {
    throw fail(world, {
      message: `The consent manager has no dialog mode "${wanted}".`,
      cause: `the modes are: ${modes.map((m) => `${m.value} ("${m.label}")`).join(', ')}`,
      hint: 'give the machine name of a mode, or the start of its label.',
    });
  }
  return mode;
}

/**
 * Assert the dialog mode of the consent manager (Configuration, User
 * interface, Klaro!): "silent" shows the visitor nothing and only blocks
 * what needs a consent, "notice" shows the notice, "notice_modal" shows it
 * as a modal, "manager" opens the consent settings at once. Drupal CMS
 * installs it silent. Give the machine name or the start of the label.
 *
 * Example #1: Then the consent dialog mode should be "silent"
 * Example #2: And the consent dialog mode should be "notice"
 * Example #3: Then the consent dialog mode should not be "silent"
 * Example #4: And the consent dialog mode should be "Notice dialog"
 * Example #5: Then the consent dialog mode should not be "manager"
 *
 */
Then(/^the consent dialog mode should( not)* be "([^"]*)"$/, async function (notCase, wanted) {
  const modes = await readDialogModes(this);
  const mode = requireDialogMode(this, modes, wanted);
  if (notCase ? !mode.checked : mode.checked) return;
  const current = modes.find((m) => m.checked);
  throw fail(this, {
    message: notCase ? `The consent dialog mode is "${mode.value}", which was not expected.` : `The consent dialog mode is not "${mode.value}".`,
    cause: `the mode is ${current ? `"${current.value}" ("${current.label}")` : 'not set'}`,
    hint: `set it first: When I set the consent dialog mode to "${notCase ? 'notice' : mode.value}"`,
  });
});

/**
 * Set the dialog mode of the consent manager and save its settings. This
 * changes the site's configuration: set it back at the end of the scenario.
 *
 * Example #1: When I set the consent dialog mode to "silent"
 * Example #2: And I set the consent dialog mode to "notice"
 * Example #3: When we set the consent dialog mode to "notice_modal"
 * Example #4: And we set the consent dialog mode to "manager"
 * Example #5: When I set the consent dialog mode to "Notice dialog"
 *
 */
When(/^(?:I |we )*set the consent dialog mode to "([^"]*)"$/, async function (wanted) {
  const modes = await readDialogModes(this);
  const mode = requireDialogMode(this, modes, wanted);
  await setChecked(this.page.locator(`input[name="dialog_mode"][value="${mode.value}"]`), true, { timeout: waitBudget(this, 'lookup') });
  await press(this, this.page.locator('[data-drupal-selector="gin-sticky-edit-submit"], #edit-submit:visible').first(), 'Save configuration');
  await waitForState(this.page.locator('.messages--status, [data-drupal-messages] [role="status"]').first(), 'visible', 'Expected the consent manager to confirm that its settings were saved.', {
    world: this,
    hint: 'a value the form refuses is named next to its field.',
  });
  await waitForPageLoad(this.page, budget(this));
});

/**
 * Assert a service of the consent manager is enabled or disabled, by its
 * name, as the "Manage" tab lists it (Configuration, User interface,
 * Klaro!, Manage). A fresh Drupal CMS enables only its two required
 * services, "Drupal CMS" and "Consent manager"; nothing that tracks a
 * visitor is on until the site owner enables it.
 *
 * Example #1: Then the "Drupal CMS" consent service should be enabled
 * Example #2: And the "Consent manager" consent service should be enabled
 * Example #3: Then the "Matomo" consent service should be disabled
 * Example #4: And the "YouTube" consent service should be disabled
 * Example #5: Then the "Google Analytics" consent service should be enabled
 *
 */
Then(/^the "([^"]*)" consent service should be (enabled|disabled)$/, async function (service, expected) {
  if (!this.page.url().includes(KLARO_SERVICES_PATH)) await navigate(this, KLARO_SERVICES_PATH);
  const rows = this.page.locator('table tbody tr');
  await waitOrFail(this, rows.first(), 'attached', waitBudget(this, 'step'), {
    message: 'The services of the consent manager did not open.',
    found: async () => `the page shows ${await regionText(this.page.locator('h1').first())}`,
    hint: CONSENT_ADMIN_HINT,
  });
  const listed = await rows.evaluateAll((trs) => trs.map((tr) => {
    const cells = [...tr.cells].map((c) => c.innerText.replace(/\s+/g, ' ').trim());
    return { status: cells[0] || '', name: cells[1] || '' };
  }));
  const row = listed.find((r) => r.name === service.trim());
  if (!row) {
    throw fail(this, {
      message: `The consent manager has no "${service}" service.`,
      cause: `the services are: ${listed.map((r) => r.name).join(', ')}`,
      hint: 'use the name the "Manage" tab lists.',
    });
  }
  if (row.status.toLowerCase() === expected) return;
  throw fail(this, {
    message: `Expected the "${service}" consent service to be ${expected}.`,
    cause: `it is ${row.status.toLowerCase()}; the enabled services are: ${listed.filter((r) => /^enabled$/i.test(r.status)).map((r) => r.name).join(', ') || 'none'}`,
    hint: 'a service is enabled or disabled in Configuration, User interface, Klaro!, Manage.',
  });
});

module.exports = { CONSENT, storedConsent };
