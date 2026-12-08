#!/usr/bin/env python3
"""Writes dist/manifest.json: runtimes/manifest.json with the version inside
each archive (its VERSION file) and its sha256, for the release."""
import json, os, sys, tarfile, datetime
dist = sys.argv[1] if len(sys.argv) > 1 else 'dist'
m = json.load(open(os.path.join(os.path.dirname(__file__), '..', 'manifest.json')))
for name, series in m['runtimes'].items():
    for s, entry in series.items():
        path = os.path.join(dist, entry['file'])
        if not os.path.exists(path):
            continue
        entry['sha256'] = open(path + '.sha256').read().strip()
        with tarfile.open(path) as t:
            entry['version'] = t.extractfile('./VERSION').read().decode().strip()
m['published'] = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
json.dump(m, open(os.path.join(dist, 'manifest.json'), 'w'), indent=2)
print('manifest.json written')
