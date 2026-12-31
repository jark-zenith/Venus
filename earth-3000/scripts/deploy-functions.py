#!/usr/bin/env python3
"""Deploys the city's edge functions to the Earth 3000 project. usage: scripts/deploy-functions.py [name ...]"""
import json, os, subprocess, sys
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
REF = 'tfymvstmvnchbmiyanzp'  # fixed on purpose
def run(tool, body):
    json.dump(body, open('.migration.json', 'w'))
    try: r = subprocess.run(['composio', 'execute', tool, '--account', 'supabase_vinic-apish', '-d', '@.migration.json'], capture_output=True, text=True, timeout=110); return (r.stdout + r.stderr)[-420:]
    finally: os.remove('.migration.json')
for n in sys.argv[1:] or ['city-ai', 'city-pay', 'city-pay-callback']:
    print(n, run('SUPABASE_DEPLOY_FUNCTION', {'ref': REF, 'slug': n, 'file_content': open(f'supabase/functions/{n}/index.ts').read()}))
    # Each function checks its caller itself (see supabase/config.toml).
    print(run('SUPABASE_UPDATE_A_FUNCTION', {'ref': REF, 'function_slug': n, 'verify_jwt': False}))
