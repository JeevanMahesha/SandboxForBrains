#!/usr/bin/python3
"""Playlist Check for the macOS Music app.

Asks which playlist to scan, then what to look for:
  1. songs that are not playable
  2. songs repeated in the same playlist
  3. songs that are also in other playlists

Runs only on this Mac. It reads Music and never adds, moves or deletes anything.
Run it by double-clicking this file, or in Terminal:  ./playlist-check.command
"""
import difflib
import json
import re
import subprocess
import sys

LIST_JS = r'''
const m = Application('Music'), p = m.userPlaylists, out = [];
const names = p.name(), ids = p.persistentID(), kinds = p.specialKind(), smart = p.smart();
for (let i = 0; i < names.length; i++)
  if (kinds[i] === 'none') out.push({name: names[i], id: ids[i], smart: smart[i], count: p[i].tracks.length});
JSON.stringify(out);
'''

READ_JS = r'''
function run(argv) {
  const m = Application('Music'), ids = m.userPlaylists.persistentID(), out = {};
  for (const id of argv) {
    const i = ids.indexOf(id);
    if (i < 0) { out[id] = null; continue; }
    const t = m.userPlaylists[i].tracks;
    if (!t.length) { out[id] = []; continue; }
    const c = [t.name(), t.artist(), t.album(), t.duration(), t.cloudStatus(), t.persistentID()];
    out[id] = c[0].map((_, k) => {
      const s = {pos: k + 1, name: c[0][k] || '', artist: c[1][k] || '', album: c[2][k] || '',
                 secs: c[3][k] || 0, status: String(c[4][k] || 'unknown'), id: c[5][k]};
      if (!['subscription', 'purchased', 'matched', 'uploaded', 'no longer available', 'removed'].includes(s.status)) {
        try { s.file = !!t[k].location(); } catch (e) { s.file = false; }
      }
      return s;
    });
  }
  return JSON.stringify(out);
}
'''

STREAMABLE = {'subscription', 'purchased', 'matched', 'uploaded'}


def music(script, *args):
    r = subprocess.run(['/usr/bin/osascript', '-l', 'JavaScript', '-e', script, *args],
                       capture_output=True, text=True)
    if r.returncode == 0:
        return json.loads(r.stdout)
    if '-1743' in r.stderr:
        sys.exit('\nThis app is not allowed to read Music yet.\nOpen System Settings > Privacy & Security > '
                 'Automation, find Terminal (or the app you ran this from), turn on Music, then run this again.')
    sys.exit('\nCould not read Music: ' + r.stderr.strip())


# ---------- comparing songs ----------

FROM = re.compile(r'[(\[]?\s*\bfrom\s*[(\[]?\s*["“\'](.+?)["”\']\s*[)\]]*', re.I)
EXTRA = re.compile(r'\s*[(\[][^()\[\]]*(soundtrack|orig[a-z]*nal|motion picture)[^()\[\]]*[)\]]', re.I)


def plain(text):
    return re.sub(r'[\W_]+', ' ', re.sub(r'\bversion\b', ' ', text.lower())).strip()


def prepare(song):
    found = FROM.search(song['name'])
    title = EXTRA.sub('', FROM.sub('', song['name']))
    movie = found.group(1) if found else re.sub(r'\s+-\s+(EP|Single)$', '', EXTRA.sub('', song['album']), flags=re.I)
    song['title'], song['movie'] = plain(title) or plain(song['name']), plain(movie)
    return song


def compare(a, b):
    """'same', 'maybe' or None."""
    if a['id'] == b['id']:
        return 'same'
    close = abs(a['secs'] - b['secs']) <= 3
    if a['title'] == b['title']:
        if a['movie'] == b['movie']:
            return 'same'
        return 'maybe' if close else None
    if close and difflib.SequenceMatcher(None, a['title'], b['title']).ratio() >= 0.8:
        return 'maybe'
    return None


def line(s):
    mins, secs = divmod(round(s['secs']), 60)
    return f"{s['name']}  |  {s['album']}  |  {mins}:{secs:02d}"


# ---------- the three checks ----------

def not_playable(songs):
    bad = []
    for s in songs:
        if s['status'] in STREAMABLE or s.get('file'):
            continue
        why = s['status'] if s['status'] in ('no longer available', 'removed') else 'no file on this Mac'
        bad.append((s, why))
    print(f'\nNOT PLAYABLE: {len(bad)} of {len(songs)} songs')
    for n, (s, why) in enumerate(bad, 1):
        print(f'  {n}. {line(s)}  ->  {why}')
    if not bad:
        print('  None found.')
    print("  (This uses the status Music shows. It doesn't play the songs.)")


def show_groups(title, groups):
    print(f'\n{title}: {len(groups)}')
    if not groups:
        print('  None found.')
    for n, g in enumerate(groups, 1):
        print(f'  {n}.')
        for where, s in g:
            print(f'     {where}: {line(s)}')


def repeats(songs):
    same, maybe, used = [], [], set()
    for i, a in enumerate(songs):
        if i in used:
            continue
        group = [i] + [j for j in range(i + 1, len(songs)) if j not in used and compare(a, songs[j]) == 'same']
        if len(group) > 1:
            used.update(group)
            same.append([(f"song {songs[k]['pos']}", songs[k]) for k in group])
    for i, a in enumerate(songs):
        for b in songs[i + 1:]:
            if compare(a, b) == 'maybe':
                maybe.append([(f"song {a['pos']}", a), (f"song {b['pos']}", b)])
    show_groups('REPEATED IN THIS PLAYLIST', same)
    show_groups('MAYBE REPEATED (similar name and length, please check)', maybe)


def in_others(songs, others):
    same, maybe = [], []
    for a in songs:
        hits = {'same': [], 'maybe': []}
        for name, theirs in others:
            for b in theirs:
                kind = compare(a, b)
                if kind:
                    hits[kind].append((name, b))
        if hits['same']:
            same.append([('this playlist', a)] + hits['same'])
        elif hits['maybe']:
            maybe.append([('this playlist', a)] + hits['maybe'])
    show_groups('ALSO IN OTHER PLAYLISTS', same)
    show_groups('MAYBE IN OTHER PLAYLISTS (similar name and length, please check)', maybe)


# ---------- questions ----------

def ask(text):
    try:
        answer = input(text).strip().lower()
    except (EOFError, KeyboardInterrupt):
        answer = 'q'
    if answer == 'q':
        print('\nBye. Nothing was changed in Music.')
        sys.exit()
    return answer


def numbers(text, limit):
    """'1,3' -> [0, 2], or None if it isn't valid."""
    parts = [p for p in re.split(r'[,\s]+', text) if p]
    if not parts or not all(p.isdigit() and 1 <= int(p) <= limit for p in parts):
        return None
    return list(dict.fromkeys(int(p) - 1 for p in parts))


def main():
    print('PLAYLIST CHECK  (only reads Music, never changes it)')
    while True:
        lists = music(LIST_JS)
        if not lists:
            sys.exit('No playlists found in Music.')
        print('\nYour playlists:')
        for n, p in enumerate(lists, 1):
            print(f"  {n}. {p['name']}  ({p['count']} songs{', smart playlist' if p['smart'] else ''})")
        while True:
            pick = numbers(ask('\nWhich playlist do you want to scan? Type its number (q to quit): '), len(lists))
            if pick and len(pick) == 1:
                break
            print(f'Please type one number from 1 to {len(lists)}.')
        chosen = lists[pick[0]]

        while True:
            print(f"\n--- {chosen['name']} ---\nWhat should I check?\n  1. Songs that are not playable"
                  '\n  2. Songs repeated in this playlist\n  3. Songs that are also in other playlists'
                  '\n  4. Choose a different playlist')
            job = ask('Type 1, 2, 3 or 4 (q to quit): ')
            if job == '4':
                break
            if job not in ('1', '2', '3'):
                print('Please type 1, 2, 3 or 4.')
                continue
            others = []
            if job == '3':
                rest = [p for p in lists if p['id'] != chosen['id']]
                if not rest:
                    print('There are no other playlists to compare with.')
                    continue
                print('\nCompare with:')
                for n, p in enumerate(rest, 1):
                    print(f"  {n}. {p['name']}")
                while True:
                    reply = ask('Type numbers like 1,3 or press Enter for all of them (q to quit): ')
                    pick = numbers(reply, len(rest)) if reply else list(range(len(rest)))
                    if pick is not None:
                        break
                    print(f'Please use numbers from 1 to {len(rest)}.')
                others = [rest[i] for i in pick]
            print('\nReading Music...')
            data = music(READ_JS, chosen['id'], *[p['id'] for p in others])
            if data[chosen['id']] is None:
                print('That playlist is no longer in Music.')
                break
            songs = [prepare(s) for s in data[chosen['id']]]
            if job == '1':
                not_playable(songs)
            elif job == '2':
                repeats(songs)
            else:
                in_others(songs, [(p['name'], [prepare(s) for s in data[p['id']] or []]) for p in others])


if __name__ == '__main__':
    main()
