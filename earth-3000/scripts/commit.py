#!/usr/bin/env python3
"""Commits the project to GitHub through the Composio CLI. usage: scripts/commit.py "message" [path ...]"""
import json, os, re, subprocess, sys
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
SKIP = {'node_modules', 'dist', '.output', '.tanstack', 'shots', '__pycache__', '.git'}
files = sys.argv[2:] or [os.path.relpath(os.path.join(r, f)) for r, ds, fs in os.walk('.') if not ds.__setitem__(slice(None), [d for d in ds if d not in SKIP]) for f in fs if not f.startswith('.env') and f != '.migration.json']
up = []
for f in sorted(files):
    text = open(f, encoding='utf-8').read()
    if re.search(r'sb_secret_[A-Za-z0-9]|sk_(live|test)_[A-Za-z0-9]{8}|eyJ[h]bGci[A-Za-z0-9_-]{20}', text): sys.exit(f'refusing to commit a secret in {f}')
    up.append({'path': f, 'content': text})
body = {'owner': 'jark-zenith', 'repo': 'Earth-3000-Venus-City', 'branch': 'main', 'message': sys.argv[1] + '\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>', 'upserts': up}
json.dump(body, open('.migration.json', 'w'))
try: print(len(up), 'files'); r = subprocess.run(['composio', 'execute', 'GITHUB_COMMIT_MULTIPLE_FILES', '-d', '@.migration.json'], capture_output=True, text=True, timeout=110); print((r.stdout + r.stderr)[-900:])
finally: os.remove('.migration.json')
