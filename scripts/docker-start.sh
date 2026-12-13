#!/bin/sh
set -eu

# An empty volume must never silently replace the production database.
# Only an explicit opt-out lets a new preview initialize its own database.
case "${REQUIRE_EXISTING_DB:-true}" in
  false|0) ;;
  *)
    if [ ! -f "$DB_DATABASE" ] || [ ! -s "$DB_DATABASE" ]; then
      echo "Existing SQLite database missing or empty at $DB_DATABASE. Check the /data mount." >&2
      exit 1
    fi
    ;;
esac

node ace.js migration:run --force
exec node bin/server.js
