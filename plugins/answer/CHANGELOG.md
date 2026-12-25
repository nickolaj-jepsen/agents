# Changelog

## [Unreleased]

## [0.8.0] - 2026-12-25

- **Breaking:** needs Claude Code 2.1.358 or later.
- `Enter` on a question fills the prompt with the answers so far, as it does on the closing row.
- `Enter` on a question that takes only your own words opens its write-in.
- Claude Code: after a write-in or note you opened with a key, saved or cancelled, the cards keep the keys, as in pi. `Esc` gives them to the prompt. Before, you had to press `Alt+a` again.
- Claude Code: on a busy machine, `Enter` no longer saves a write-in or note as empty.
- Claude Code: typing in the prompt takes the keys back from the cards, and the row above the prompt says so.
- Claude Code: an image pasted in a write-in or note is sent with your reply. It is saved to your temporary folder and the answer names the file. Before, only the words `[Image #1]` were sent.
- Claude Code: `Enter` takes a file from the `@` list in a write-in, a note or a question. Before, it saved the half-typed name.
- Claude Code: **Send reply** and `s` put a reply that names a file in the prompt for you to send with `Enter`, which attaches the file. Before, only its name was sent.
- pi: on npm: `pi install npm:@fireproofed/pi-answer`. If you installed it from `~/.nickolaj-agents` before, run `pi remove ~/.nickolaj-agents/answer` first, or pi loads both.

## [0.7.0] - 2026-12-22

- Answer from the prompt: type `1a 2b 3 yes, but only on main`, and in a terminal the cards fill in as you type. `Enter` sends the answers as the usual reply, with any text after a blank line under them.
- Ask about a question: **Ask about it** or `?` on a card sends `About Q5: …` as your message, and the round stays open with its answers.
- **Take 5 recommended** at the end of the cards, or `y` there, accepts the recommendation of every question you have not answered.
- A question whose title says "(pick several)" or "select all that apply" takes several options, whatever its recommendation names.
- When new questions repeat ones you had answered, their answers and notes come along.
- Claude Code: rounds you sent stay cards after a resume, with your answers on them. Before, they went back to plain text.
- An update no longer drops a round you had not sent: it is back with its answers when you resume.

## [0.6.1] - 2026-12-22

- `/answer` brings a round back after a different message even when you had answered none of it. Before, such a round was gone.
- When new questions arrive over answers you had not sent, those answers are set aside: send the new round and `/answer` brings the earlier one back.
- Claude Code: questions that arrive while you type a write-in or a note get their cards. Before, they were left as plain text.

## [0.6.0] - 2026-12-22

- **Breaking:** needs Claude Code 2.1.352 or later.
- In a terminal you type a write-in or a note in the prompt itself, in Claude Code and pi: click its row or press its key and type. The card shows the words as you type them, `Enter` saves, `Esc` cancels, and your draft comes back after. The separate field, with its second click or `Alt+a`, is gone.
- Claude Code: after you save a write-in or a note the keyboard stays with the prompt; press `Alt+a` to go on with the cards' keys.

## [0.5.0] - 2026-12-15

- Claude Code: filling the reply over a prompt that holds only spaces or blank lines now keeps them under the reply, as in pi, instead of replacing them.
- Claude Code: the cards take pi's keys too: `s` on the review sends your answers, `x` clears the shown question's answer and `y` takes a recommendation of several options. The row above the prompt lists them where it has room.

## [0.4.0] - 2026-12-08

- **Breaking:** needs Claude Code 2.1.337 or later.
- Claude Code: `ctrl+x q` at the prompt does what `/answer` does.
- A round you have not answered yet comes back with its answers and notes when you resume or fork the conversation, goes back to where it stood when you rewind, and stays through a compaction. A round left in a conversation saved by an earlier version does not come back.
- Once you scroll up the transcript, the row above the prompt says a question waits below, and a click on it jumps there. In a round taller than the screen the row keeps its key hints.
- Sending your answers from the card starts a turn that Claude Code counts as yours, as your own message would.

## [0.3.0] - 2026-12-01

- A question whose recommendation names several options now takes several answers: a click or a letter adds an option or takes it out. Before, the first pick replaced the rest and the card turned into a pick-one.
- Licensed under GPL-3.0-or-later. It stated no licence before.

## [0.2.0] - 2026-11-25

- First versioned release.
