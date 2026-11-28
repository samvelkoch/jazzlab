#!/usr/bin/env python3
"""Re-check every YouTube id of content/backing.json through YouTube's oEmbed endpoint (stdlib only).

200 with a title and an author_name = alive and embeddable; 401 / 403 = embedding disabled or private; 404 = gone.
Prints the dead ones (and title / channel drift against the catalog) and exits 1 if any id is dead.

    python3 scripts/check_backing.py            # check content/backing.json
    python3 scripts/check_backing.py path.json  # another catalog file
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OEMBED = 'https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v='


def oembed(vid):
    req = urllib.request.Request(OEMBED + vid, headers={'User-Agent': 'jazzlab-check/1'})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.status, json.loads(r.read().decode('utf-8'))
        except urllib.error.HTTPError as e:
            return e.code, None
        except (urllib.error.URLError, TimeoutError):
            time.sleep(1 + attempt)
    return 0, None  # no network


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'content', 'backing.json')
    with open(path, encoding='utf-8') as f:
        cat = json.load(f)
    tracks = cat['tracks']
    dead, drift = [], []
    for t in tracks:
        code, d = oembed(t['id'])
        if code != 200 or not d or not d.get('title') or not d.get('author_name'):
            dead.append((t['id'], code, t.get('title', '')))
        elif d['title'] != t.get('title') or d['author_name'] != t.get('channel'):
            drift.append((t['id'], d['title'], d['author_name']))
    for vid, code, title in dead:
        print(f'DEAD  {vid}  HTTP {code or "no answer"}  {title}')
    for vid, title, ch in drift:
        print(f'DRIFT {vid}  now: {title} / {ch}')
    print(f'checked {len(tracks)}, passed {len(tracks) - len(dead)}, dead {len(dead)}, title/channel changed {len(drift)}')
    return 1 if dead else 0


if __name__ == '__main__':
    sys.exit(main())
