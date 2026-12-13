#!/bin/sh
set -eu

# An empty volume must never silently replace the production database.
# A new PR preview can initialize its own database on first start.
if [ "${REQUIRE_EXISTING_DB:-false}" = true ] && { [ ! -f "$DB_DATABASE" ] || [ ! -s "$DB_DATABASE" ]; }; then
  echo "Existing SQLite database missing or empty at $DB_DATABASE. Check the /data mount." >&2
  exit 1
fi

node ace.js migration:run --force
exec node bin/server.js
