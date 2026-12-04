# Tables whose DATA is derived from other tables and rebuilt by `node ace recs:run` after a restore
# (docs/recommendations-reference.md). backup.sh dumps their schema but not their rows; restore.sh's
# --verify-against parity check skips them. Price history (`product_price_changes`) is source data
# and stays in the dump. Sourced by both scripts: keep the list here only.
# shellcheck disable=SC2034
DERIVED_TABLES="product_stats rec_shop_state product_neighbors"
