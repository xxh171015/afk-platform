---
name: afk-plat
description: "[AFK] Look at, edit, confirm, or unblock platform specs and tickets. Use when the person asks about a spec or ticket without starting grill-with-docs, to-spec, or to-tickets."
disable-model-invocation: true
---

Before anything else, read `.afk/planning.md` and `.afk/issue-tracker.md` in this repo and follow them. Then do what the person asked: look at, edit, confirm, or unblock specs and tickets.
Whenever the contents of these files are no longer in your context, for example after the conversation was compacted,
read them again before you go on.

After you fetch a ticket (`plat ticket view T-n --md`, or the equivalent in `.afk/issue-tracker.md`), the same session may go on with native `/implement` or `/code-review`. The ticket and spec you just fetched are the ones to use; do not look them up on the code host.
