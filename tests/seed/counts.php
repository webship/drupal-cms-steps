<?php

/**
 * @file
 * Prints the counts of what the suite touches, one "<what> <count>" line
 * each, for CI to compare before and after two runs of the suite: a second
 * green run, and the same counts, prove the suite leaves the site as it
 * found it.
 *
 * Run with: ddev drush php:script seed/counts.php (tests/seed/counts.sh).
 */

$entity_type_manager = \Drupal::entityTypeManager();
$types = [
  'node',
  'taxonomy_term',
  'menu_link_content',
  'media',
  'file',
  'path_alias',
  'block_content',
  'comment',
  'content_moderation_state',
  'user',
  'user_role',
  // Drupal CMS: the page builder's pages, patterns and the components of its
  // Library, the redirects, the webform submissions and what sits in the
  // trash.
  'canvas_page',
  'pattern',
  'component',
  'redirect',
  'webform_submission',
];
// The trash hides deleted items from an entity query; counted with it
// switched off, a deleted item the suite did not purge shows up.
$trash = \Drupal::hasService('trash.manager') ? \Drupal::service('trash.manager') : NULL;
$count_all = function (string $type) use ($entity_type_manager): int {
  return (int) $entity_type_manager->getStorage($type)->getQuery()->accessCheck(FALSE)->count()->execute();
};
foreach ($types as $type) {
  if (!$entity_type_manager->hasDefinition($type)) {
    continue;
  }
  $count = $trash ? $trash->executeInTrashContext('ignore', fn () => $count_all($type)) : $count_all($type);
  print "$type $count\n";
}

// The content items whose layout is overridden (Layout Builder): a scenario
// that overrides one reverts it.
$definitions = \Drupal::service('entity_field.manager')->getFieldStorageDefinitions('node');
if (isset($definitions['layout_builder__layout'])) {
  $count = $entity_type_manager->getStorage('node')->getQuery()->accessCheck(FALSE)->exists('layout_builder__layout')->count()->execute();
  print "node_layout_override $count\n";
}
