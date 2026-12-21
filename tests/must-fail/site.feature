@must-fail
Feature: Site steps that must fail, and what they say
  tests/check-must-fail.js runs these scenarios and checks that each one
  fails at its last step with the message its description announces, the
  page and a hint.

  Scenario: A dialog mode the consent manager is not in
    Fails with: The consent dialog mode is not "manager".
    Given I am a logged in user with the "admin" user
    Then the consent dialog mode should be "manager"

  Scenario: A consent service the site does not have
    Fails with: The consent manager has no "No such service" service.
    Given I am a logged in user with the "admin" user
    Then the "No such service" consent service should be enabled

  Scenario: The dashboard for a visitor
    Fails with: The dashboard is not on screen.
    Given I am not logged in
    And I am on the homepage
    Then I should see the dashboard
