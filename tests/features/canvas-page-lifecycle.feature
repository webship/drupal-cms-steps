Feature: The life of a builder page
  As an editor
  I want to create, build, publish and remove a builder page in the editor
  So that the whole path of a page is known to work, from "Add Page" to the trash

  Background:
    Given the site template is "drupal_cms_starter"
    And I am a logged in user with the "admin" user

  @critical
  Scenario: An editor creates, builds, publishes and deletes a page in the editor
    When I add a builder page from the Pages listing
    Then I should see the page builder
    And the page builder should show the page as "Draft"
    When I set the builder page "Title" to "Builder lifecycle page"
    And I set the builder page "URL alias" to "/canvas-lifecycle-page"
    Then the page builder should have at least 1 pending change
    When I open the "Components" tab in the page builder Library
    And I insert the "Heading" component from the page builder Library
    And I set the page builder component option "Heading" to "Lifecycle heading"
    Then the page builder preview should show "Lifecycle heading"
    And the page builder "Layers" panel should list "Heading"
    And the page builder "Layers" panel should not list "Image"
    When I publish the page builder changes through the editor
    Then the page builder should show the page as "Published"
    And the page builder should not show the page as "Draft"
    And the page builder should have no pending changes
    And the page builder "Pages" panel should list "Builder lifecycle page"
    When I visit the "Builder lifecycle page" builder page
    Then the page should return HTTP status 200
    And the path should be "/canvas-lifecycle-page"
    And I should see "Lifecycle heading"
    When I open the "Home" builder page in the editor
    And I delete the "Builder lifecycle page" page from the page builder page list
    Then the page builder "Pages" panel should not list "Builder lifecycle page"
    And the "Builder lifecycle page" builder page should not exist
    And the builder pages trash should hold "Builder lifecycle page"
    When I purge "Builder lifecycle page" from the builder pages trash
    Then the builder pages trash should not hold "Builder lifecycle page"

  Scenario: A component is duplicated and deleted through the Layers panel
    Given there is a new builder page "Builder layers page" at "/canvas-layers-page"
    When I add the "Heading" component to the bottom of the "Builder layers page" builder page and publish it:
      | heading_text | Layers heading |
    And I open the "Builder layers page" builder page in the editor
    Then the page builder "Layers" panel should list "Heading"
    When I duplicate the "Heading" component in the page builder Layers
    Then the "Builder layers page" builder page should have 2 components
    And the page builder should have at least 1 pending change
    When I select the "Heading" component in the page builder Layers
    And I set the page builder component option "Heading" to "Layers heading, edited"
    Then the page builder preview should show "Layers heading, edited"
    When I delete the "Heading" component in the page builder Layers
    Then the "Builder layers page" builder page should have 1 component
    When I discard the pending page builder changes
    Then the page builder should have no pending changes
    And the page builder preview should show "Layers heading"
    And the page builder preview should not show "Layers heading, edited"
    When I delete the "Builder layers page" builder page
    And I purge "Builder layers page" from the builder pages trash
    Then the builder pages trash should not hold "Builder layers page"

  # A deleted page goes to the trash and keeps its URL alias there. The page builder then
  # refuses to publish another page at that alias, until the first is purged.
  Scenario: A page in the trash keeps its URL alias until it is purged
    Given there is a new builder page "Builder alias page" at "/canvas-alias-page"
    When I delete the "Builder alias page" builder page
    Then the "Builder alias page" builder page should not exist
    And the builder pages trash should hold "Builder alias page"
    When I add a builder page from the Pages listing
    And I set the builder page "Title" to "Builder alias successor"
    And I set the builder page "URL alias" to "/canvas-alias-page"
    Then publishing the page builder changes through the editor should fail with "The alias /canvas-alias-page is already in use in this language."
    # the page builder keeps the refusal with the pending change until the field
    # changes, so the alias is entered again once the trash is purged.
    When I purge "Builder alias page" from the builder pages trash
    And I open the "Builder alias successor" builder page in the editor
    And I set the builder page "URL alias" to "/canvas-alias-successor"
    And I set the builder page "URL alias" to "/canvas-alias-page"
    And I publish the page builder changes through the editor
    Then the page builder should show the page as "Published"
    When I visit the "Builder alias successor" builder page
    Then the page should return HTTP status 200
    And the path should be "/canvas-alias-page"
    When I delete the "Builder alias successor" builder page
    And I purge "Builder alias successor" from the builder pages trash
    Then the builder pages trash should not hold "Builder alias successor"

  Scenario: A deleted page is restored from the trash
    Given there is a new builder page "Builder restore page" at "/canvas-restore-page"
    When I delete the "Builder restore page" builder page
    And I am on "/canvas-restore-page"
    Then the page should return HTTP status 404
    When I restore "Builder restore page" from the builder pages trash
    Then the builder pages trash should not hold "Builder restore page"
    And the "Builder restore page" builder page should exist
    When I visit the "Builder restore page" builder page
    Then the page should return HTTP status 200
    When I delete the "Builder restore page" builder page
    And I purge "Builder restore page" from the builder pages trash
    Then the "Builder restore page" builder page should not exist
