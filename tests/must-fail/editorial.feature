@must-fail
Feature: Editorial steps that must fail, and what they say
  tests/check-must-fail.js runs these scenarios and checks that each one
  fails at its last step with the message its description announces, the
  page and a hint. The Starter site template brings the trash, the
  scheduler and the editorial workflow.

  Background:
    Given the site template is "drupal_cms_starter"

  Scenario: A deleted item the trash does not hold
    Fails with: The content trash does not hold "No such deleted page".
    Given I am a logged in user with the "admin" user
    Then the content trash should hold "No such deleted page"

  Scenario: An item the scheduled content does not list
    Fails with: The scheduled content does not list "No such scheduled item".
    Given I am a logged in user with the "admin" user
    Then the scheduled content should list "No such scheduled item"

  Scenario: A workflow state the workflow does not have
    Fails with: The "Basic" workflow has no "Archived" state.
    Given I am a logged in user with the "admin" user
    Then the "Basic" workflow should have the "Archived" state
