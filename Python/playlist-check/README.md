# Playlist Check

A small script for the macOS Music app. It asks which playlist to scan, then what to check:

1. Songs that are not playable
2. Songs repeated in the same playlist
3. Songs that are also in other playlists

It runs only on your Mac and only reads Music. It never adds, moves or deletes songs.

## What you need

- A Mac with the Music app and your playlists in it
- Python 3. If you don't have it, run `xcode-select --install` once
- Permission to read Music. macOS may ask on the first run: click **Allow**

There are no packages to install.

## Run it

```bash
git clone https://github.com/JeevanMahesha/SandboxForBrains.git
./SandboxForBrains/Python/playlist-check/playlist-check.command
```

Type a number to answer each question, or `q` to quit.

If you clicked **Don't Allow** by mistake, open System Settings > Privacy & Security > Automation, find Terminal and turn on Music.

## Good to know

- "Not playable" is based on the status Music shows. The script doesn't play the songs.
- "Maybe" results are songs with a similar name and length. Check them yourself.
- It can miss a repeat if the two names are spelled very differently.
- For check 3, leave out any backup playlist, or nearly every song will be listed.
