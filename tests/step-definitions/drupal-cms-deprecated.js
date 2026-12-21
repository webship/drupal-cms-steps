'use strict';

// The step phrases renamed in 2.3.0, and the old phrases kept as deprecated
// aliases until 2.4.0.
//
// Not a step file of its own: the step files take `Given`, `When` and `Then`
// from `steps` here instead of from cucumber-js. Each one registers the step
// as written and, when this table names its pattern, the old phrase too, with
// the same body and a warning the first time a run uses it.
//
// Up to 2.2.8 the page builder's phrases carried the name of the platform
// module ("Canvas"), which a step phrase must not (the steps standard, rule
// 4.3): `I open the "Home" Canvas page in the editor` is now
// `I open the "Home" builder page in the editor`. "Builder page" names a page
// made with the page builder; "page builder" names the editor and its parts
// (its Library, its Layers, its preview). The old phrases keep working in
// 2.3.x; tests/check-phrases.js proves that every phrase of 2.2.8 still
// resolves to exactly one definition.

const cucumber = require('@cucumber/cucumber');

const UNTIL = '2.4.0';

// `now`: the pattern as the step file writes it; `old`: the 2.2.8 phrase, with
// the same capture groups in the same order; `use`: the new phrase as a person
// writes it, for the warning.
const RENAMED = [
  // drupal-canvas.steps.js
  { now: /^(?:there is |I have |we have )?a new builder page "([^"]*)" at "([^"]*)"$/, old: /^(?:there is |I have |we have )?a new Canvas page "([^"]*)" at "([^"]*)"$/, use: 'Given a new builder page "Landing" at "/landing"' },
  { now: /^(?:I |we )*create a builder page "([^"]*)" at "([^"]*)" with the "([^"]*)" component:$/, old: /^(?:I |we )*create a Canvas page "([^"]*)" at "([^"]*)" with the "([^"]*)" component:$/, use: 'When I create a builder page "Welcome" at "/welcome" with the "Heading" component:' },
  { now: /^(?:I |we )*create a builder page "([^"]*)" at "([^"]*)" with the "([^"]*)" component$/, old: /^(?:I |we )*create a Canvas page "([^"]*)" at "([^"]*)" with the "([^"]*)" component$/, use: 'When I create a builder page "Promo" at "/promo" with the "Hero CTA" component' },
  { now: /^(?:I |we )*add the "([^"]*)" component to the bottom of the "([^"]*)" builder page( and publish(?: it)?)?:$/, old: /^(?:I |we )*add the "([^"]*)" component to the bottom of the "([^"]*)" Canvas page( and publish(?: it)?)?:$/, use: 'When I add the "Heading" component to the bottom of the "Landing" builder page and publish it:' },
  { now: /^(?:I |we )*add the "([^"]*)" component to the bottom of the "([^"]*)" builder page( and publish(?: it)?)?$/, old: /^(?:I |we )*add the "([^"]*)" component to the bottom of the "([^"]*)" Canvas page( and publish(?: it)?)?$/, use: 'When I add the "Text" component to the bottom of the "Landing" builder page' },
  { now: /^(?:I |we )*publish the (?:pending )?page builder changes$/, old: /^(?:I |we )*publish the (?:pending )?Canvas (?:page )?changes$/, use: 'When I publish the page builder changes' },
  { now: /^(?:I |we )*delete the "([^"]*)" builder page$/, old: /^(?:I |we )*delete the "([^"]*)" Canvas page$/, use: 'When I delete the "Landing" builder page' },
  { now: /^(?:I |we )*(?:visit|go to) the "([^"]*)" builder page$/, old: /^(?:I |we )*(?:visit|go to) the "([^"]*)" Canvas page$/, use: 'When I visit the "Home" builder page' },
  { now: /^the "([^"]*)" builder page should( not)* exist$/, old: /^the "([^"]*)" Canvas page should( not)* exist$/, use: 'Then the "Home" builder page should exist' },
  { now: /^the page builder component library should( not)* list the "([^"]*)" component$/, old: /^the Canvas component library should( not)* list the "([^"]*)" component$/, use: 'Then the page builder component library should list the "Heading" component' },
  { now: /^(?:I |we )*open the "([^"]*)" builder page in the editor$/, old: /^(?:I |we )*open the "([^"]*)" Canvas page in the editor$/, use: 'When I open the "Home" builder page in the editor' },
  { now: /^(?:I |we )*should( not)* see the page builder$/, old: /^(?:I |we )*should( not)* see the Canvas editor$/, use: 'Then I should see the page builder' },
  { now: /^(?:I |we )*open the "(Patterns|Components)" tab in the page builder Library$/, old: /^(?:I |we )*open the "(Patterns|Components)" tab in the Canvas Library$/, use: 'When I open the "Components" tab in the page builder Library' },
  { now: /^the page builder Library "(Patterns|Components)" tab should( not)* list "([^"]*)"$/, old: /^the Canvas Library "(Patterns|Components)" tab should( not)* list "([^"]*)"$/, use: 'Then the page builder Library "Components" tab should list "Heading"' },
  { now: /^(?:I |we )*insert the "([^"]*)" (component|pattern) from the page builder Library$/, old: /^(?:I |we )*insert the "([^"]*)" (component|pattern) from the Canvas Library$/, use: 'When I insert the "Heading" component from the page builder Library' },
  { now: /^(?:I |we )*set the page builder component option "([^"]*)" to "([^"]*)"$/, old: /^(?:I |we )*set the Canvas component option "([^"]*)" to "([^"]*)"$/, use: 'When I set the page builder component option "Heading" to "Welcome"' },
  { now: /^(?:I |we )*publish the page builder changes through the editor$/, old: /^(?:I |we )*publish the Canvas page changes through the editor$/, use: 'When I publish the page builder changes through the editor' },
  { now: /^(?:I |we )*(?:filter|search) the page builder Library (?:by|for) "([^"]*)"$/, old: /^(?:I |we )*(?:filter|search) the Canvas Library (?:by|for) "([^"]*)"$/, use: 'When I filter the page builder Library by "Heading"' },
  { now: /^the "([^"]*)" builder page should have (at least )?(\d+) components?$/, old: /^the "([^"]*)" Canvas page should have (at least )?(\d+) components?$/, use: 'Then the "Landing" builder page should have 1 component' },
  // drupal-canvas-pages.steps.js
  { now: /^(?:I |we )*add a (?:new )?builder page from the Pages listing$/, old: /^(?:I |we )*add a (?:new )?Canvas page from the Pages listing$/, use: 'When I add a builder page from the Pages listing' },
  { now: /^(?:I |we )*set the builder page "([^"]*)" to "([^"]*)"$/, old: /^(?:I |we )*set the Canvas page "([^"]*)" to "([^"]*)"$/, use: 'When I set the builder page "Title" to "Landing"' },
  { now: /^the page builder should( not)* show the page as "([^"]*)"$/, old: /^the Canvas editor should( not)* show the page as "([^"]*)"$/, use: 'Then the page builder should show the page as "Draft"' },
  { now: /^the page builder should have (no|at least \d+|\d+) pending changes?$/, old: /^the Canvas editor should have (no|at least \d+|\d+) pending changes?$/, use: 'Then the page builder should have no pending changes' },
  { now: /^publishing the page builder changes through the editor should fail with "([^"]*)"$/, old: /^publishing the Canvas (?:page )?changes through the editor should fail with "([^"]*)"$/, use: 'Then publishing the page builder changes through the editor should fail with "is already in use"' },
  { now: /^(?:I |we )*discard the (?:pending )?page builder changes$/, old: /^(?:I |we )*discard the (?:pending )?Canvas changes$/, use: 'When I discard the pending page builder changes' },
  { now: /^(?:I |we )*open the "(Library|Layers|Code|Pages|Templates|Brand kit)" panel in the page builder$/, old: /^(?:I |we )*open the "(Library|Layers|Code|Pages|Templates|Brand kit)" panel in the Canvas editor$/, use: 'When I open the "Layers" panel in the page builder' },
  { now: /^the page builder "(Layers|Code|Pages|Templates|Brand kit)" panel should( not)* list "([^"]*)"$/, old: /^the Canvas "(Layers|Code|Pages|Templates|Brand kit)" panel should( not)* list "([^"]*)"$/, use: 'Then the page builder "Pages" panel should list "Home"' },
  { now: /^(?:I |we )*select the "([^"]*)" component in the page builder Layers$/, old: /^(?:I |we )*select the "([^"]*)" component in the Canvas Layers$/, use: 'When I select the "Heading" component in the page builder Layers' },
  { now: /^(?:I |we )*(delete|duplicate) the "([^"]*)" component in the page builder Layers$/, old: /^(?:I |we )*(delete|duplicate) the "([^"]*)" component in the Canvas Layers$/, use: 'When I delete the "Heading" component in the page builder Layers' },
  { now: /^the page builder preview should( not)* show "([^"]*)"$/, old: /^the Canvas preview should( not)* show "([^"]*)"$/, use: 'Then the page builder preview should show "Welcome"' },
  { now: /^(?:I |we )*delete the "([^"]*)" page from the page builder page list$/, old: /^(?:I |we )*delete the "([^"]*)" page from the Canvas page list$/, use: 'When I delete the "Landing" page from the page builder page list' },
  // drupal-canvas-library.steps.js
  { now: /^(?:I |we )*save the "([^"]*)" component as the page builder pattern "([^"]*)"$/, old: /^(?:I |we )*save the "([^"]*)" component as the Canvas pattern "([^"]*)"$/, use: 'When I save the "Heading" component as the page builder pattern "Page heading"' },
  { now: /^the page builder pattern library should( not)* list the "([^"]*)" pattern$/, old: /^the Canvas pattern library should( not)* list the "([^"]*)" pattern$/, use: 'Then the page builder pattern library should list the "Page heading" pattern' },
  { now: /^(?:I |we )*delete the "([^"]*)" page builder pattern$/, old: /^(?:I |we )*delete the "([^"]*)" Canvas pattern$/, use: 'When I delete the "Page heading" page builder pattern' },
  { now: /^(?:I |we )*open the "([^"]*)" template in the page builder$/, old: /^(?:I |we )*open the "([^"]*)" template in the Canvas editor$/, use: 'When I open the "Full content template" template in the page builder' },
  { now: /^the page builder should( not)* be editing "([^"]*)"$/, old: /^the Canvas editor should( not)* be editing "([^"]*)"$/, use: 'Then the page builder should be editing "Home"' },
  { now: /^(?:I |we )*open the media library of the page builder component option "([^"]*)"$/, old: /^(?:I |we )*open the media library of the Canvas component option "([^"]*)"$/, use: 'When I open the media library of the page builder component option "Image"' },
  { now: /^the page builder component option "([^"]*)" should( not)* hold the media "([^"]*)"$/, old: /^the Canvas component option "([^"]*)" should( not)* hold the media "([^"]*)"$/, use: 'Then the page builder component option "Image" should hold the media "sample.png"' },
  // drupal-cms-trash.steps.js: the old phrases name only the builder pages
  // ("Canvas pages"), so the content trash has one definition.
  { now: /^(?:I am |we are )*on the (content|builder pages?) trash(?: page)?$/, old: /^(?:I am |we are )*on the (Canvas pages?) trash(?: page)?$/, use: 'Given I am on the builder pages trash' },
  { now: /^the (content|builder pages?) trash should( not)* hold "([^"]*)"$/, old: /^the (Canvas pages?) trash should( not)* hold "([^"]*)"$/, use: 'Then the builder pages trash should hold "Landing"' },
  { now: /^(?:I |we )*(restore|purge) "([^"]*)" from the (content|builder pages?) trash$/, old: /^(?:I |we )*(restore|purge) "([^"]*)" from the (Canvas pages?) trash$/, use: 'When I purge "Landing" from the builder pages trash' },
  // drupal-site-templates.steps.js
  { now: /^the site should have at least (\d+) builder pages?$/, old: /^the site should have at least (\d+) Canvas pages?$/, use: 'Then the site should have at least 1 builder page' },
];

const BY_SOURCE = new Map(RENAMED.map((entry) => [entry.now.source, entry]));
const warned = new Set();

/**
 * Say once per run that an old phrase was used, and what to write instead.
 *
 * @param {{old: RegExp, use: string}} entry
 */
function warn(entry) {
  if (warned.has(entry.old.source)) return;
  warned.add(entry.old.source);
  console.warn(`[drupal-cms-steps] The step /${entry.old.source}/ is deprecated and goes in ${UNTIL}; write it as: ${entry.use}`);
}

/**
 * A cucumber-js step function (Given, When, Then) that also registers the old
 * phrase of a renamed step, with the same options and body.
 *
 * @param {Function} define - cucumber-js's Given, When or Then.
 * @returns {Function}
 */
function withAlias(define) {
  return function defineStep(pattern, ...rest) {
    define(pattern, ...rest);
    const entry = pattern instanceof RegExp ? BY_SOURCE.get(pattern.source) : null;
    if (!entry) return;
    const body = rest[rest.length - 1];
    const options = rest.length > 1 ? rest[0] : null;
    const alias = function (...args) {
      warn(entry);
      return body.apply(this, args);
    };
    if (options) define(entry.old, options, alias);
    else define(entry.old, alias);
  };
}

const steps = {
  Given: withAlias(cucumber.Given),
  When: withAlias(cucumber.When),
  Then: withAlias(cucumber.Then),
};

module.exports = { RENAMED, UNTIL, steps };
