@must-fail
Feature: Page builder steps that must fail, and what they say
  tests/check-must-fail.js runs these scenarios and checks that each one
  fails at its last step with the message its description announces, the
  page and a hint.

  Scenario: A builder page the site does not have
    Fails with: Expected a builder page titled "No such builder page".
    Given I am a logged in user with the "admin" user
    Then the "No such builder page" builder page should exist

  Scenario: More builder pages than the site has
    Fails with: Expected at least 999 builder page(s).
    Given I am a logged in user with the "admin" user
    Then the site should have at least 999 builder pages

  Scenario: A pattern the Library does not hold
    Fails with: The page builder pattern library does not list the "No such pattern" pattern.
    Given I am a logged in user with the "admin" user
    Then the page builder pattern library should list the "No such pattern" pattern
