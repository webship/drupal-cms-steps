Feature: The page builder
  As a site builder
  I want to build builder pages through the editor and through its API
  So that the page builder Drupal CMS ships works end to end

  Background:
    Given the site template is "drupal_cms_starter"
    And I am a logged in user with the "admin" user

  Scenario: The component library offers the theme's components
    Then the page builder component library should list the "Heading" component
    And the page builder component library should list the "sdc.mercury.text" component
    And the page builder component library should list the "block.system_branding_block" component
    And the page builder component library should not list the "Legacy slider" component

  @critical
  Scenario: A page is built and published through the page builder API
    Given there is a new builder page "Builder API page" at "/canvas-api-page"
    When I add the "Heading" component to the bottom of the "Builder API page" builder page and publish it:
      | heading_text | Heading from the API |
      | level        | 2                    |
    And I visit the "Builder API page" builder page
    Then the page should return HTTP status 200
    And I should see "Heading from the API"
    When I add the "Text" component to the bottom of the "Builder API page" builder page
    And I publish the pending page builder changes
    Then the "Builder API page" builder page should have 2 components
    And the "Builder API page" builder page should have at least 1 component
    When I visit the "Builder API page" builder page
    Then I should see "Heading from the API"
    When I delete the "Builder API page" builder page
    And I purge "Builder API page" from the builder pages trash
    Then the builder pages trash should not hold "Builder API page"

  Scenario: A page with one configured component is created in one step
    When I create a builder page "Builder one-shot page" at "/canvas-one-shot-page" with the "sdc.mercury.heading" component:
      | heading_text | One-shot heading |
    And I visit the "Builder one-shot page" builder page
    Then I should see "One-shot heading"
    And the "Builder one-shot page" builder page should exist
    When I delete the "Builder one-shot page" builder page
    And I purge "Builder one-shot page" from the builder pages trash
    Then the "Builder one-shot page" builder page should not exist

  @critical
  Scenario: A component is inserted and published through the editor
    Given there is a new builder page "Builder editor page" at "/canvas-editor-page"
    When I open the "Builder editor page" builder page in the editor
    Then I should see the page builder
    When I open the "Components" tab in the page builder Library
    Then the page builder Library "Components" tab should list "Heading"
    And the page builder Library "Components" tab should list "Hero CTA"
    And the page builder Library "Components" tab should not list "Legacy slider"
    When I filter the page builder Library by "Heading"
    Then the page builder Library "Components" tab should list "Heading"
    And the page builder Library "Components" tab should not list "Hero CTA"
    When I filter the page builder Library by ""
    And I insert the "Heading" component from the page builder Library
    And I set the page builder component option "Heading" to "Heading from the editor"
    And I publish the page builder changes through the editor
    And I visit the "Builder editor page" builder page
    Then I should see "Heading from the editor"
    When I delete the "Builder editor page" builder page
    And I purge "Builder editor page" from the builder pages trash
    Then the builder pages trash should not hold "Builder editor page"

  Scenario: A fresh install ships no patterns yet
    When I open the "Home" builder page in the editor
    And I open the "Patterns" tab in the page builder Library
    Then the page builder Library "Patterns" tab should not list "Hero slider"

  Scenario: The content editor may open the page builder
    Given I am a logged in user with the "content editor" user
    When I open the "Home" builder page in the editor
    Then I should see the page builder
