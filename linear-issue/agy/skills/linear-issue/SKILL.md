---
name: linear-issue
description: Draft a Linear issue from the conversation or a note, check for duplicates, and ask for approval before filing.
---

# Linear issue

Draft a Linear issue for the user to review before anything is filed.

## Steps

1. **Gather context**: Read the user's request, the relevant part of the conversation, and any referenced note or code file.
2. **Check Linear MCP**: Use the connected Linear MCP server to discover the available teams, workflow statuses, labels, and projects, and search open issues for possible duplicates covering the same problem.
3. **Prepare a draft**:
   - Title (short, specific)
   - Description (Markdown: problem, evidence/context, expected behavior)
   - Team, status, priority, labels, and project
   - Any likely duplicate issue found (id, title, link)
4. **Confirm before filing**: Present the draft concisely and use `ask_question` to confirm whether to create the issue, comment on a duplicate instead, revise the draft, or cancel.
5. **File only after explicit approval**: Call the Linear MCP create/comment tool only after the user approves. Report the created issue identifier and URL.
