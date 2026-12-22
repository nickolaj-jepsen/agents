---
featured: false
requires:
  - "A terminal with inline graphics for pictures; other terminals show a readable image label"
  - "ImageMagick (`magick` on PATH) for JPEG previews in Claude Code"
order: 12
---

See the pictures Claude Code or pi links in a reply, not just their paths.

## In pi

Ask pi to share a screenshot or compare two pictures. The plugin asks pi to use Markdown links and
previews the first two linked files beneath its reply. Use pi's expand-tools shortcut (normally
`Ctrl+O`) to see the rest, up to 24 per reply. **Open original** links to the full file.

Only paths are added to the session, not image bytes or extra model messages. PNGs and JPEGs up to
2 MiB and 16 megapixels can preview inline. Larger files, GIFs, WebPs, missing files and terminals
without graphics get labels and paths instead. The gallery respects pi's `terminal.showImages` and
`terminal.imageWidthCells` settings. Pi still handles image reads, pasted images and tool results
itself; the plugin doesn't add a second copy of those previews.

## In Claude Code

- **A file Claude reads.** A folded `Read` group shows its first picture at up to a third of the
  terminal's height. Press `Ctrl+O` to see each result fitted to the viewport.
- **A file Claude sends you.** `SendUserFile` adds previews below Claude's attachment list, unless
  it uses attach-only mode.
- **Files Claude links in a reply.** Ask for links, for example `[Before](before.png)` and
  `[After](after.png)`, to see them together. Select **Show N more** to reveal the next three, up to
  24 distinct local links per reply.
- **A picture you paste, or one a tool returns.** Claude's terminal also previews PNG and JPEG bytes
  pasted into a prompt or returned in tool results, such as MCP screenshots.

- **`/images`, or `ctrl+x i`.** Opens a pane with one card for each picture the session drew, the oldest first.
  Tab or the arrows move between cards; Enter or a click shows that picture full in the pane, with
  **Open original**, and Escape returns to the sheet. A second Escape closes the pane. The sheet keeps the newest 12 pictures, and no more than 8 MiB of inline
  picture bytes between them; the oldest fall out first. Pi has no sheet.

Select **Open original** beneath a local picture to open the source file, not a resized preview.
It's a terminal file link: use your terminal's link gesture, often Ctrl-click or Cmd-click. If file
links aren't supported or you're connected over SSH, the full path is there to copy.

## In Claude Desktop

A file Claude reads, or sends you with `SendUserFile`, is drawn from its PNG bytes, a JPEG once it is
converted, up to 2 MiB of pictures together in one result. Past that, or for a file that is neither,
you get the picture's name. There is no **Open original** and no `/images`, and links in replies and pasted pictures are
not drawn there yet. This has not been looked at in Desktop by the owner.

## Configure

If images don't appear in tmux, enable `allow-passthrough` and `focus-events`.

## Limits

- The plugin draws in terminal transcripts and, for Read and SendUserFile, in Claude Desktop; VS Code and the mobile apps show a picture's name only.
- GIF and WebP files get a link and no inline picture, as do JPEGs that can't be converted.
- A gallery of linked files keeps their paths, not copies: scrolling back shows the files as they
  are now.
- Bare paths, code blocks and remote URLs in a reply don't trigger file access.
- Pasted and tool-returned bytes aren't necessarily files, so they have no **Open original**. To
  bound memory, inline pastes are kept for the four most recent prompts that carried an image, in
  the running session. Clipboard images are never saved to disk.
