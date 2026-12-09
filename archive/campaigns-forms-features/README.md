# Archived: campaigns and hosted-forms features

Removed from the WordPress build on 2026-12-09 because the campaigns (email broadcasts, drips, unsubscribe) and hosted forms features are no longer needed.
Nothing is deleted. Files keep their original relative paths under plugin/, theme/ and docs/.
Restore by moving them back (plugin -> wp-content/plugins/ttl-booking, theme -> wp-content/themes/ttl/assets/js/behaviors, docs -> docs).
Also needed to restore: the forms importer was removed from cli/crm.php and the `ttlb import-legacy` dispatcher moved to cli/legacy.php.
The local DB still has unused wp_ttlb_camp_* and wp_ttlb_forms* tables.
