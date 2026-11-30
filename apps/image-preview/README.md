---
tagline: "Preview local PNG and JPEG images in the Claude Code terminal transcript."
featured: false
requires:
  - "A terminal with inline graphics for pictures; other terminals show a readable image label"
  - "ImageMagick (`magick` on PATH) for JPEG previews"
order: 12
---

Folded `Read` groups show the first picture at up to a third of the terminal height. Press `Ctrl+O` to see each result fitted to the viewport. `SendUserFile` adds previews below Claude’s attachment list unless it uses attach-only mode.

Select **Open original** beneath a local picture to open the source file, not a resized preview. It’s a terminal file link: use your terminal’s link gesture (often Ctrl-click or Cmd-click). If file links aren’t supported or you’re connected over SSH, the full path is there to copy. GIF and WebP files get a link rather than an inline picture, as do JPEGs that can’t be converted.

Link local files in an assistant reply, for example `[Before](before.png)` and `[After](after.png)`, to see them together. Select **Show N more** to reveal the next three (up to 24 distinct local links per reply). These galleries keep file paths, not copies: scrolling back shows the files as they are now. Bare paths, code blocks and remote URLs don’t trigger file access.

Claude’s terminal also previews PNG and JPEG bytes pasted into a prompt or returned in tool results such as MCP screenshots. Those bytes aren’t necessarily files, so there’s no **Open original** action for them. To bound memory, the plugin keeps inline pastes for the four most recent image-bearing prompts in the running session; it never saves clipboard images to disk.

If images don't appear in tmux, enable `allow-passthrough` and `focus-events`.
