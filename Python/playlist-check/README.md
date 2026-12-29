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

1. Get the repo. Skip this if you already have it.

   ```bash
   git clone https://github.com/JeevanMahesha/SandboxForBrains.git
   ```

2. Go to the script's folder.

   ```bash
   cd SandboxForBrains/Python/playlist-check
   ```

3. Run the script. Keep the `./` at the start.

   ```bash
   ./playlist-check.command
   ```

4. Type a number to answer each question and press Enter:
   - **Which playlist do you want to scan?** Pick one from the list.
   - **What should I check?** Type `1`, `2` or `3` for the checks above, or `4` to choose a different playlist.
   - For check 3, it also asks which playlists to compare with. Type numbers like `1,3`, or press Enter for all.

Type `q` at any question to quit.

## If it doesn't run

| Message | What to do |
|---|---|
| `command not found: playlist-check.command` | Add `./` at the start: `./playlist-check.command` |
| `no such file or directory` | You are in a different folder. Do step 2 first |
| `permission denied` | Run `chmod +x playlist-check.command` once, then try again |
| `This app is not allowed to read Music yet` | Open System Settings > Privacy & Security > Automation, find Terminal (or the app you ran it from) and turn on Music |

## Good to know

- "Not playable" is based on the status Music shows. The script doesn't play the songs.
- "Maybe" results are songs with a similar name and length. Check them yourself.
- It can miss a repeat if the two names are spelled very differently.
- For check 3, leave out any backup playlist, or nearly every song will be listed.
