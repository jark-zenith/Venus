#!/bin/sh
# Applies one migration to the Earth 3000 project through the Composio CLI. The project is fixed on purpose.
set -eu
REF=tfymvstmvnchbmiyanzp
name=$(basename "$1" .sql)
python3 - "$1" "$name" "$REF" > .migration.json <<'P'
import json, sys
json.dump({"ref": sys.argv[3], "name": sys.argv[2], "query": open(sys.argv[1]).read()}, sys.stdout)
P
trap 'rm -f .migration.json' EXIT
composio execute SUPABASE_APPLY_A_MIGRATION --account supabase_vinic-apish -d @.migration.json
