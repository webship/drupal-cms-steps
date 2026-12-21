Feature: The page builder Library, templates and media
  As a site builder
  I want patterns, templates and media to work in the page builder
  So that pages are built from reusable parts and from the media library

  Background:
    Given the site template is "drupal_cms_starter"
    And I am a logged in user with the "admin" user

  Scenario: A component is saved as a pattern, inserted on a page and removed
    Given there is a new builder page "Builder pattern page" at "/canvas-pattern-page"
    When I add the "Heading" component to the bottom of the "Builder pattern page" builder page and publish it:
      | heading_text | Pattern heading |
    And I open the "Builder pattern page" builder page in the editor
    And I save the "Heading" component as the page builder pattern "Webship heading pattern"
    Then the page builder pattern library should list the "Webship heading pattern" pattern
    When I open the "Patterns" tab in the page builder Library
    Then the page builder Library "Patterns" tab should list "Webship heading pattern"
    When I insert the "Webship heading pattern" pattern from the page builder Library
    Then the "Builder pattern page" builder page should have 2 components
    When I delete the "Webship heading pattern" page builder pattern
    Then the page builder pattern library should not list the "Webship heading pattern" pattern
    When I discard the pending page builder changes
    And I delete the "Builder pattern page" builder page
    And I purge "Builder pattern page" from the builder pages trash
    Then the builder pages trash should not hold "Builder pattern page"

  Scenario: The Templates panel lists the content template and the page template
    When I open the "Home" builder page in the editor
    And I open the "Templates" panel in the page builder
    Then the page builder "Templates" panel should list "Utility page"
    And the page builder "Templates" panel should list "Full content template"
    And the page builder "Templates" panel should list "Mercury theme"
    And the page builder "Templates" panel should not list "Landing page"

  Scenario: The content template of the Utility page opens in the editor
    When I open the "Home" builder page in the editor
    Then the page builder should be editing "Home"
    When I open the "Full content template" template in the page builder
    Then the page builder should be editing "Utility page - Full content template"
    And the page builder should not be editing "Home"
    And the url should match "/canvas/template/node/page/full"

  Scenario: The Pages panel lists the pages of the site
    When I open the "Home" builder page in the editor
    And I open the "Pages" panel in the page builder
    Then the page builder "Pages" panel should list "Home"
    And the page builder "Pages" panel should not list "Old landing"

  Scenario: An image is uploaded to the media library from a page builder component
    Given there is a new builder page "Builder media page" at "/canvas-media-page"
    When I add the "Image" component to the bottom of the "Builder media page" builder page
    And I open the "Builder media page" builder page in the editor
    And I select the "Image" component in the page builder Layers
    And I open the media library of the page builder component option "Image"
    And I upload "tests/fixtures/sample.png" to the media library with the alternative text "A blue sample image"
    And I insert the selected media
    Then the page builder component option "Image" should hold the media "sample.png"
    And the page builder component option "Image" should not hold the media "other.png"
    When I publish the page builder changes through the editor
    And I visit the "Builder media page" builder page
    Then I should see an image with the "A blue sample image" alt text
    When I delete the "Builder media page" builder page
    And I purge "Builder media page" from the builder pages trash
    And I am on "/admin/content/media"
    And I open the "Delete" link in the "sample.png" row
    And I confirm the deletion
    Then I should see a status message
