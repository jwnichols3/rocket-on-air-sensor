# screensavers

What the wall panel shows instead of the plain AVAILABLE screen, outside work hours and on
holidays. Built in, by theme:

- **Christmas:** `village`, `sleigh`, `lights`, `hearth`
- **City:** `city`, `neon`, `rain`, `studio`
- **Nature:** `autumn`, `blossom`, `campfire`, `fireflies`, `reef`, `sunset`
- **Sky:** `balloons`, `space`

The theme is free text in the file. It groups the menu on the panel's settings page.

## Choose one, and when it plays

Open `http://<panel>/onair/savers` (device login). There are three independent options, and the
first one that applies wins:

1. **On holidays** - all day on the dates in the list.
2. **After hours** - outside each day's work hours, and on days off.
3. **Whenever I am available** - instead of the plain AVAILABLE screen, at any time.

Each has its own screensaver, and its own switches for the date and time and for AVAILABLE on top.
Preview plays a choice on the panel for a minute.

A screensaver covers AVAILABLE and nothing else. It also stops when the panel has not heard the
Receiver for a minute, and when the night schedule turns the screen off.

## Add one

Open the admin console, **Screensavers**, and drop in a picture or an `.onsaver` file. A picture
becomes a screensaver with optional snow. The panel sees it within a minute; no reflash.

Uploads are kept in `savers/` next to the Receiver's `config.json`. Copying an `.onsaver` file
into that folder works too.

## Draw a new animated one

1. Copy a folder in `scenes/` and edit its `scene.mjs`. It draws on a canvas and returns a
   background, small pictures and the layers that move them. `tools/build.mjs` documents the
   shape, and `lib/pack.mjs` every setting.
2. `node screensavers/tools/build.mjs <id> --frames <folder>` writes `built/<id>.onsaver` and
   sample pictures drawn by the panel's own engine. A Receiver running from this folder serves
   `built/` at once; add `--out <folder>` to keep a draft away from the panel.
3. Upload the file, or commit it to make it built in.

Watch the "% of the screen changes per frame" line. The panel repaints only what moved: about
25% runs at 20 frames a second.

| Path | What it is |
|---|---|
| `FORMAT.md` | the file, byte by byte |
| `lib/` | the writer, and shared drawing code |
| `scenes/`, `built/` | the sources, and the files the Receiver serves |
| `tools/` | the generator, and a renderer that uses the panel's engine |
