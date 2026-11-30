---
tagline: "Preview local PNG and JPEG images in the Claude Code terminal transcript."
featured: false
requires:
  - "A terminal with inline graphics for pictures; other terminals show a readable image label"
  - "ImageMagick (`magick` on PATH) for JPEG previews"
order: 12
---

When Claude reads, sends or links a picture, you see the picture in the transcript and not only its
path. There is nothing to run: install it and ask Claude to look at an image.

## Use

- **A file Claude reads.** A folded `Read` group shows its first picture at up to a third of the
  terminal's height. Press `Ctrl+O` to see each result fitted to the viewport.
- **A file Claude sends you.** `SendUserFile` adds previews below Claude's attachment list, unless
  it uses attach-only mode.
- **Files Claude links in a reply.** Ask for links, for example `[Before](before.png)` and
  `[After](after.png)`, to see them together. Select **Show N more** to reveal the next three, up to
  24 distinct local links per reply.
- **A picture you paste, or one a tool returns.** Claude's terminal also previews PNG and JPEG bytes
  pasted into a prompt or returned in tool results, such as MCP screenshots.

Select **Open original** beneath a local picture to open the source file, not a resized preview.
It's a terminal file link: use your terminal's link gesture, often Ctrl-click or Cmd-click. If file
links aren't supported or you're connected over SSH, the full path is there to copy.

## Configure

If images don't appear in tmux, enable `allow-passthrough` and `focus-events`.

## Limits

- Claude Code's terminal only.
- GIF and WebP files get a link and no inline picture, as do JPEGs that can't be converted.
- A gallery of linked files keeps their paths, not copies: scrolling back shows the files as they
  are now.
- Bare paths, code blocks and remote URLs in a reply don't trigger file access.
- Pasted and tool-returned bytes aren't necessarily files, so they have no **Open original**. To
  bound memory, inline pastes are kept for the four most recent prompts that carried an image, in
  the running session. Clipboard images are never saved to disk.
