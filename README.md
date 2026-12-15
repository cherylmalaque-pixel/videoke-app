# Videoke — Offline Karaoke

A browser-based karaoke player that keeps your songs and lyrics on your device. It includes an original, synthesized instrumental demo song with synced Tagalog lyrics. Add other audio and `.lrc` files you have permission to use.

## Run and install

1. Serve this folder from a secure origin (HTTPS), or from `localhost` for local testing. For example, on Windows with Python installed, run `py -m http.server 8000` in this folder and open `http://localhost:8000`. For an Android phone, use an HTTPS-hosted copy; `localhost` only works on that same phone.
2. Open the app once while online and wait for **Sabay sa Liwanag** to appear in the song book; the app shell and demo audio are then cached. On a supported phone browser, use **Add to Home screen** / **Install app** to use it like an app.
3. Use **Add songs** and **Add synced lyrics (.lrc)**. Files with matching names (for example, `My Song.mp3` and `My Song.lrc`) are paired automatically. Add `[ti:Song Title]` and `[ar:Artist Name]` headers in an LRC file to show the title and singer.
4. Once the app is installed and opened at least once, the player, included demo song, and imported song library work offline.

The included demo is an original synthesized instrumental, not a recording or a commercial-song catalog.

The browser must support IndexedDB, service workers, and the audio format. Audio and lyrics are stored locally in the browser's site storage; clearing browser data or uninstalling may remove them.

## Lyric format

Standard LRC timestamps such as `[00:12.34]Lyric line` sync one line at a time. Multiple timestamps on a line are supported. Enhanced LRC word timestamps such as `[00:12.00]<00:12.00>Hello <00:12.40>there` highlight words individually. Optional `[ti:Song Title]`, `[ar:Artist Name]`, and `[offset:120]` headers are supported. Use the timing controls to fine-tune sync for a song; adjustments are saved locally.

## Controls

- Space: play/pause
- Left/right arrows: seek 5 seconds
- F: toggle full screen
- Use the `±0.1s` and `±1s` buttons to adjust lyric timing
