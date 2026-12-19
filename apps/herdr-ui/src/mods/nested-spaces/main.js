// The sidebar: every repo, on any machine, then one row with New space and the rest. A repo is
// a folder: its tab says which machine it is on and its name, and the card under it holds its
// checkouts, each a bar with its branch, git counters, PR, new agent and open-in, over its
// agents and shells. A bar has the machine's color, and a worktree's a cyan tree on it.
// Rows keep their place whatever their status; ctrl-shift-j shows the agent that has needed
// you longest.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { childCounts, childRow, childrenOf, clean } from "./child-row.js";
import { agentName } from "./agent-name.js";
import { dropIndex, moved, SLOP } from "../../shared/drop.js";
import { repoNames } from "./repo-names.js";
import { plainText } from "@agents/herdr/ask.ts";
import { answerAction, askOf } from "../../shared/answer.js";
import { FLEXOKI } from "../../shared/machine.js";
import { loadMachine } from "../../shared/machine-load.js";
import { baseOf as base, distroOf, shortHome } from "../../shared/platform.js";
import { windowsHere } from "../../shared/windows.js";
import {
  isArray,
  isObject,
  isObjectOfObjects,
  readJSON,
  waitingSince,
  repoName,
  atOnce,
  activeChild,
  agentLine,
  all,
  afterFailedCheck,
  dropGone,
  dropWatches,
  foldedParts,
  landed,
  leftBehind,
  machineHues,
  mix,
  shellName,
  span,
} from "./sidebar-logic.js";
import {
  agents,
  terminals,
  focused,
  setAgentOrder,
  spaces,
  machines,
  panes,
  run,
  openOverlay,
  exec,
  hc,
  theme,
  watchFolder,
  settings,
  window,
  layout,
  nextCommand,
  shared,
  setShared,
  checking,
} from "herdr";

const ICON = (name) => `mods/workspace-chrome/${name}.svg`;
const OWN = (name) => `mods/nested-spaces/${name}.svg`;

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: the header's toggle narrows it.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}
const where = (s, ps) => JSON.stringify([s.machine ?? null, place(s, ps)]);
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 10000;
// Places looked at together: a few hundred spaces at once would run out of open files.
const AT_ONCE = 6;
// A space waits this long for its git before it shows, so a worktree appears on its
// repo's rail instead of jumping there.
const SETTLE_IN = 1500;

const STATES = ["blocked", "done", "working", "idle"];
const statusOf = (s) => (s === "error" ? "blocked" : STATES.includes(s) ? s : "idle");
// Hosts get a Flexoki accent each, unless the machine's file names theirs, for their part of a
// repo's tab and its checkouts' bars: laid low over the background by `fill`, enough to tell
// them apart at a glance. Not green, orange or red, the colors of done, blocked and failing,
// nor cyan, the tree's; this computer first.
const HUES = [FLEXOKI.purple, FLEXOKI.yellow, FLEXOKI.magenta, FLEXOKI.blue];
// The tree that marks a worktree on every host: cooler than the green of a finished agent, so
// the two do not read as one state.
const PINE = FLEXOKI.cyan;
// Solid, not see-through: what a color is laid over differs between a tab and its card.
const fill = (color, t) => mix(color, t.background, 0.27);
const soft = (color, t) => mix(color, t.foreground, 0.5);

// bg tasks are helpers: a chip on the agent that started them, beside its subagents, which its
// bridge lists in a label on its own terminal (`child-row.js`).
const isBg = (k) => (k?.report?.app ?? k?.app ?? k?.agent) === "bg";
const isHelper = isBg;
// A bg task's monitor stays open after the task ends. Finished (exit 0: done,
// stopped or already seen: idle), it has nothing left to show; failures (error) stay.
const finishedBg = (k) => isBg(k) && (k.status === "done" || k.status === "idle");
const failedBg = (k) => isBg(k) && k.status === "error";
// How long a failed bg task stays listed, from when this sidebar first saw it fail.
const FAILED_FOR = 60000;

const PR_EVERY = 120000;
const FOLD_MS = 160;
// Asking wt about every worktree takes seconds of work: seldom, and not while starting up.
const WT_EVERY = 1800000;
const WT_FIRST = 20000;
const NO_PR = new Set(["main", "master", "(detached)"]);

// Sorts `list` in place by where each item's key is in `order`; unlisted items keep
// their order after the listed ones.
function ranked(list, order, key) {
  if (!order?.length) return list;
  const at = new Map(order.map((k, i) => [k, i]));
  const rank = (x) => at.get(key(x)) ?? order.length;
  const index = new Map(list.map((x, i) => [x, i]));
  return list.sort((a, b) => rank(a) - rank(b) || index.get(a) - index.get(b));
}

const gitTip = (g) =>
  g?.dirty === true
    ? "Uncommitted changes (including untracked files)"
    : g?.dirty === false
      ? "Working tree clean"
      : "Git status unavailable";

// A checkout's diff against HEAD, as +added −removed.
function lineBits(g, t) {
  const lines = g?.lines;
  return h_flex()
    .flex_none()
    .gap(4)
    .items_center()
    .text_size(10.5)
    .font_normal()
    .when(lines?.added > 0, (el) =>
      el.child(div().text_color(soft(t.ansi10, t)).child(`+${lines.added}`)),
    )
    .when(lines?.removed > 0, (el) =>
      el.child(div().text_color(soft(t.ansi9, t)).child(`\u2212${lines.removed}`)),
    );
}

// Its commits ahead of and behind upstream, beside the branch they belong to.
function commitBits(g, t) {
  return h_flex()
    .flex_none()
    .gap(3)
    .items_center()
    .text_size(10.5)
    .font_semibold()
    .when(g?.ahead > 0, (el) =>
      el.child(
        div()
          .text_color(soft(t.ansi10, t))
          .tooltip("Commits ahead of upstream")
          .child(`\u2191${g.ahead}`),
      ),
    )
    .when(g?.behind > 0, (el) =>
      el.child(
        div()
          .text_color(soft(t.ansi9, t))
          .tooltip("Commits behind upstream")
          .child(`\u2193${g.behind}`),
      ),
    );
}

function prChip(pr, t) {
  const state =
    pr.state === "MERGED" ? "merged" : pr.failing ? "failing" : pr.draft ? "draft" : "open";
  const color = { merged: t.ansi5, failing: t.ansi9, draft: t.dim, open: t.ansi2 }[state];
  return div()
    .id(`pr-${pr.url}`)
    .flex_none()
    .px(5)
    .rounded(4)
    .bg(color + "33")
    .text_size(10.5)
    .font_semibold()
    .text_color(soft(color, t))
    .cursor_pointer()
    .tooltip(`#${pr.number} · ${state}\n${pr.title}`)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      cx.stop_propagation();
      cx.open_url(pr.url);
    })
    .child(`#${pr.number}`);
}

function mark(t, status, size) {
  const color = t[status] ?? t.dim;
  if (status === "working")
    return svg(ICON("spinner"))
      .size(size + 4)
      .spin(900)
      .text_color(color);
  return status === "idle"
    ? div()
        .size(size)
        .rounded(size / 2)
        .border(1)
        .border_color(color)
    : div()
        .size(size)
        .rounded(size / 2)
        .bg(color);
}

function pic(t, a, size) {
  if (isBg(a))
    return svg(ICON("terminal"))
      .size(size - 1)
      .text_color(t.dim);
  const program = a.program;
  if (program?.icon)
    return (program.tint ? svg(program.icon).text_color(t.muted) : image(program.icon)).size(size);
  return svg(ICON("terminal")).size(size).text_color(t.dim);
}

// A button that is part of the bar or tab it sits in: no box of its own until pointed at.
function iconButton(t, { id, icon, size = 12, tip, width = 24, height = 22 }, click) {
  return h_flex()
    .id(id)
    .w(width)
    .h(height)
    .flex_none()
    .justify_center()
    .items_center()
    .rounded(5)
    .text_color(t.muted)
    .cursor_pointer()
    .hover((b) => b.bg(t.foreground + "26").text_color(t.foreground))
    .tooltip(tip)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      cx.stop_propagation();
      click(cx);
    })
    .child(svg(icon).size(size).flex_none());
}

// Whether the focused pane is this agent's. Herdr keeps naming the last agent while a shell has
// focus, so `agent` only counts when no terminal does.
function shows(address) {
  const f = focused();
  return f?.terminal ? f.terminal === address : f?.agent === address;
}

export default class Spaces extends View {
  init(_props, cx) {
    this.git = {}; // where() -> { top, name, branch, ahead, behind, lines, dirty, repo, linked }, null: not a repo
    this.checked = {}; // where() -> when it was last looked at
    this.unsure = new Set(); // where()s git couldn't answer for (a machine away)
    this.pending = new Set(); // where()s to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its where() at the last look
    this.watching = new Map(); // local repos' git folders -> their pending watchFolder
    this.seen = Object.fromEntries(spaces().map((s) => [s.id, 0])); // space -> first seen
    this.given = readJSON(localStorage, "spaces.named", {}, isObject); // see repo-names.js
    this.renaming = {}; // space -> { name, at }: a rename sent, until spaces() shows it
    this.machines = [];
    this.machineColors = {}; // name ("" here) -> #rrggbb, from the machine's file
    this.reconnecting = readJSON(localStorage, "machines.reconnecting", {}, isObjectOfObjects);
    for (const state of Object.values(this.reconnecting)) state.busy = false;
    this.foldedRepos = new Set(readJSON(localStorage, "repos.folded", [], isArray));
    // Repos with no agents fold by themselves; these were opened anyway.
    this.openedRepos = new Set(readJSON(localStorage, "repos.opened", [], isArray));
    this.failedAt = readJSON(localStorage, "bg.failedAt", {}, isObject); // address -> ms
    this.expired = new Set(); // failed bg tasks past FAILED_FOR
    // address -> { s, at }: the status an agent is in and since when (Herdr doesn't say).
    this.since = readJSON(localStorage, "status.since", {}, isObject);
    this.prs = {}; // checkout key -> PR or null
    this.prChecked = {};
    this.prQueue = [];
    this.visible = []; // checkouts drawn last, for PR lookups
    this.open = new Set(); // chips, shells and settled lines shown open
    // Drag order: repo ids, and per repo its checkout keys; new ones go after.
    this.repoOrder = readJSON(localStorage, "order.repos", [], isArray);
    this.checkoutOrder = readJSON(localStorage, "order.checkouts", {}, isObject);
    this.drag = null; // { kind: "repo" | "checkout", scope, id, over }
    // Agent rows, by address, in the order dragged; new ones go after.
    this.agentOrder = readJSON(localStorage, "order.agents", [], isArray);
    this.rowDrag = null; // { id, from, y, start, sizes, over }: set on a press, a drag once `over` is a number
    this.cardSizes = {}; // repo id -> height of its card, open or folded
    this.rowSizes = {}; // address -> height of that agent's block, as laid out
    this.droppedAt = 0; // when a row drag last ended, so its release is no click
    this.needs = [];
    this.scroll = ScrollHandle.new(); // the list's position: the active space is brought into view through it
    this.revealed = null; // the active space last brought into view, and where it was
    this.revealedAt = -1;
    this.leftBehind = {}; // machine ("" here) -> worktrees wt could close there
    this.leftAt = Date.now() - WT_EVERY + WT_FIRST; // when wt was last asked
    this.tick = Date.now();
    if (checking()) return; // `herdr-app check` runs init() for real: start nothing
    this.refreshMachines(cx);
    cx.timer.every(15000, (cx) => this.refreshMachines(cx));
    // Refresh only when the refs could have changed (see `due`).
    cx.timer.every(250, (cx) => this.checkNew(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        // The palette entries of mod.json name these: src/lib/palette.spec.ts keeps them in step.
        switch (command) {
          case "new-space":
            this.openNewSpace("dialog");
            break;
          case "open-from":
            this.openFromActive("dialog");
            break;
          case "work-queue":
            run("layout.select", { stack: "panel-body", child: "workqueue" });
            run("layout.show", { id: "panel" });
            break;
          case "next-needs":
            this.nextNeeds();
            break;
          case "answer":
            this.answerLongest();
            break;
        }
        cx.notify();
      }
    });
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces();
    let waiting = false;
    for (const s of sp) {
      this.seen[s.id] ??= now;
      if (now - this.seen[s.id] < SETTLE_IN + 250) waiting = true;
    }
    const ps = panes();
    const due = this.due(now, sp, ps);
    if (due.size) this.refreshGit(due, cx);
    this.nameSpaces(now, sp, ps);
    this.trackFailures(now, cx);
    this.trackSince(now);
    this.duePrs(now, cx);
    this.countLeftBehind(now, cx);
    // Ages on blocked and finished rows count up by the minute.
    if (waiting || now - this.tick > 30000) {
      this.tick = now;
      cx.notify();
    }
  }

  // Each space by its repo's name, for every client of the core doc (see repo-names.js).
  nameSpaces(now, sp, ps) {
    if (!sp.length) return; // not loaded yet: keep what was given
    const repoOf = (s) => {
      const key = where(s, ps);
      if (!(key in this.git) || this.unsure.has(key)) return undefined;
      return this.git[key]?.name ?? null;
    };
    const { renames, given } = repoNames(sp, repoOf, this.given, now);
    for (const r of renames) {
      const sent = this.renaming[r.id];
      if (sent?.name === r.name && now - sent.at < 5000) continue;
      this.renaming[r.id] = { name: r.name, at: now };
      run("space.rename", r);
    }
    const saved = JSON.stringify(given);
    if (saved !== JSON.stringify(this.given)) {
      this.given = given;
      localStorage.setItem("spaces.named", saved);
    }
  }

  // bg doesn't say when a task ended, so time a failure from when it was first seen here.
  trackFailures(now, cx) {
    const all = terminals();
    if (!all.length) return; // not loaded yet: keep the clocks
    const failed = new Set(
      all.filter((k) => k.state === "live" && failedBg(k)).map((k) => k.address),
    );
    let changed = false;
    for (const address of Object.keys(this.failedAt))
      if (!failed.has(address)) {
        delete this.failedAt[address];
        changed = true;
      }
    for (const address of failed)
      if (!(address in this.failedAt)) {
        this.failedAt[address] = now;
        changed = true;
      }
    if (changed) localStorage.setItem("bg.failedAt", JSON.stringify(this.failedAt));
    const expired = [...failed].filter((address) => now - this.failedAt[address] >= FAILED_FOR);
    if (expired.length !== this.expired.size || expired.some((a) => !this.expired.has(a))) {
      this.expired = new Set(expired);
      cx.notify();
    }
  }

  // Herdr gives an agent's status, not since when: start a clock at each change.
  trackSince(now) {
    const list = agents();
    if (!list.length) return; // not loaded yet: keep the clocks
    let changed = false;
    const live = new Set();
    for (const a of list) {
      live.add(a.address);
      const s = statusOf(a.status);
      if (this.since[a.address]?.s !== s) {
        this.since[a.address] = { s, at: now };
        changed = true;
      }
    }
    for (const address of Object.keys(this.since))
      if (!live.has(address)) {
        delete this.since[address];
        changed = true;
      }
    if (changed) localStorage.setItem("status.since", JSON.stringify(this.since));
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps) {
    const at = {};
    for (const s of sp) at[s.id] = where(s, ps);
    const keys = new Set(Object.values(at).filter((k) => JSON.parse(k)[1]));
    const spaceByTab = new Map(sp.flatMap((s) => s.tabs.map((tab) => [tab.id, s])));
    for (const p of ps) {
      const s = spaceByTab.get(p.tab);
      if (s && p.cwd) keys.add(JSON.stringify([s.machine ?? null, p.cwd]));
    }
    dropGone(keys, this.git, this.checked, this.unsure);
    this.unwatch();
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at))
      if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const busy = {};
    for (const p of ps) {
      const s = spaceByTab.get(p.tab);
      if (!p.terminal || !s) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) {
        const key = p.cwd ? JSON.stringify([s.machine ?? null, p.cwd]) : at[s.id];
        this.sameRepo(key, keys).forEach((k) => due.add(k));
      }
    }
    this.busy = busy;
    for (const m of machines()) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false)
        for (const k of keys) if (JSON.parse(k)[0] === m.name) due.add(k);
      this.ready[m.name] = ready;
    }
    if (window()?.active) {
      for (const k of keys) {
        const asks = this.git[k] || this.unsure.has(k);
        if (asks && now - (this.checked[k] ?? 0) > FALLBACK) due.add(k);
      }
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["machine", "ls", "--json"]);
        if (r.code === 0)
          this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary);
      } catch {}
      this.machineColors = (await loadMachine()).machineColors;
      cx.notify();
    });
  }

  rebuilt(machine) {
    return (
      machine?.state === "unreachable" &&
      /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "")
    );
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = (this.reconnecting[name] ??= { machine, removed: false });
    state.busy = true;
    state.error = null;
    localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const ask = async (args) => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try {
              error = JSON.parse(r.stdout || r.stderr).error?.message;
            } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        await atOnce(keys, AT_ONCE, (key) => this.check(key, cx));
      }
      this.unwatch();
      this.refreshing = false;
      cx.notify();
    });
  }

  // Stops watching the repos no place shows any more.
  unwatch() {
    const used = new Set(
      Object.values(this.git)
        .filter(Boolean)
        .map((g) => JSON.parse(g.repo))
        .filter(([on]) => !on)
        .map(([, repo]) => repo),
    );
    for (const w of dropWatches(this.watching, used)) w?.cancel(); // a null one has not started
  }

  // One place's git: branch, ahead/behind, diff, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // Keep path reads separate: a folder name may itself contain a newline.
      const [r, common] = await all([
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      ]);
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        const no = /not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr);
        const left = afterFailedCheck(this.git[key], no);
        this.git[key] = left.facts;
        if (left.unsure) this.unsure.add(key);
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = r.stdout.replace(/\n$/, ""),
        repo = common.stdout.replace(/\n$/, "");
      const [branch, counts, status, diff] = await all([
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
        exec("git", ["--no-optional-locks", "status", "--porcelain", "--untracked-files=normal"], {
          cwd,
          on,
        }),
        exec("git", ["diff", "--no-ext-diff", "--no-textconv", "--numstat", "HEAD", "--"], {
          cwd,
          on,
        }),
      ]);
      const name = repoName(repo);
      const [ahead, behind] =
        counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      // HEAD compares the combined staged + unstaged result, without double-counting.
      // An unborn branch has no HEAD: all tracked content is still in its index.
      const diffResult =
        diff.code === 0
          ? diff
          : await exec(
              "git",
              ["diff", "--no-ext-diff", "--no-textconv", "--numstat", "--cached", "--"],
              { cwd, on },
            );
      const lines =
        diffResult.code === 0
          ? diffResult.stdout.split("\n").reduce(
              (total, line) => {
                const [added, removed] = line.split("\t");
                if (/^\d+$/.test(added)) total.added += Number(added);
                if (/^\d+$/.test(removed)) total.removed += Number(removed);
                return total;
              },
              { added: 0, removed: 0 },
            )
          : null;
      this.git[key] = {
        top,
        name,
        lines,
        dirty: status.code === 0 ? Boolean(status.stdout.trim()) : null,
        branch:
          branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)",
        ahead,
        behind,
        repo: JSON.stringify([on, repo]),
        linked: repo !== `${top}/.git`,
      };
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      const left = afterFailedCheck(this.git[key], false);
      this.git[key] = left.facts;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    this.watching.set(repo, null);
    cx.spawn(async (cx) => {
      let w = null;
      try {
        for (;;) {
          if (!this.watching.has(repo)) return;
          w = watchFolder(repo);
          this.watching.set(repo, w);
          await w;
          // Cancelled (the repo is no longer shown), or another loop took over.
          if (this.watching.get(repo) !== w) return;
          const mine = JSON.stringify([null, repo]);
          this.refreshGit(
            Object.keys(this.git).filter((k) => this.git[k]?.repo === mine),
            cx,
          );
        }
      } catch {
        if (this.watching.get(repo) === w) this.watching.delete(repo);
      }
    });
  }

  // Each drawn checkout's PR, through gh on its machine, every PR_EVERY while in front.
  duePrs(now, cx) {
    if (!window()?.active) return;
    for (const c of this.visible)
      if (
        !this.prQueue.some((q) => q.key === c.key) &&
        now - (this.prChecked[c.key] ?? 0) > PR_EVERY
      ) {
        this.prChecked[c.key] = now;
        this.prQueue.push(c);
      }
    if (!this.prQueue.length || this.prBusy) return;
    this.prBusy = true;
    cx.spawn(async (cx) => {
      while (this.prQueue.length) {
        const c = this.prQueue.shift();
        try {
          const r = await exec(
            "gh",
            ["pr", "view", c.branch, "--json", "number,state,isDraft,title,url,statusCheckRollup"],
            { cwd: c.top, on: c.on, timeout: 20000 },
          );
          if (r.code !== 0) this.prs[c.key] = null;
          else {
            const p = JSON.parse(r.stdout);
            const bad = ["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED"];
            this.prs[c.key] =
              p.state === "CLOSED"
                ? null
                : {
                    number: p.number,
                    state: p.state,
                    draft: p.isDraft,
                    title: clean(p.title),
                    url: p.url,
                    failing: (p.statusCheckRollup ?? []).some((k) =>
                      bad.includes(k.conclusion || k.state),
                    ),
                  };
          }
        } catch {} // no gh there, or the machine is away: keep what it showed
        cx.notify();
      }
      this.prBusy = false;
    });
  }

  // The worktrees nobody needs any more, counted by wt on each machine that has it, while the
  // window is in front.
  countLeftBehind(now, cx) {
    if (this.leftBusy || !window()?.active || now - this.leftAt < WT_EVERY) return;
    this.leftAt = now;
    this.leftBusy = true;
    cx.spawn(async (cx) => {
      // On Windows itself `wt` is Windows Terminal, which would open a window.
      const on = [
        ...(windowsHere() ? [] : [null]),
        ...this.machines.filter((k) => k.state === "connected").map((k) => k.name),
      ];
      const left = {};
      for (const name of on) {
        try {
          const r = await exec("wt", ["list", "--all", "--json"], { on: name, timeout: 60000 });
          const shown = new Set(
            Object.entries(this.git)
              .filter(([k, g]) => g && JSON.parse(k)[0] === name)
              .map(([, g]) => g.top),
          );
          // wt exits 1 when one repository could not be read; the rest is still there.
          const n = leftBehind(r.stdout, shown);
          if (n) left[name ?? ""] = n;
        } catch {} // no wt there, or the machine is away
      }
      this.leftBehind = left;
      this.leftBusy = false;
      cx.notify();
    });
  }

  // wt's own checklist, in a tab on each machine that has some; nothing is closed unasked.
  cleanUp() {
    for (const name of Object.keys(this.leftBehind)) {
      const argv = ["wt", "clean", "--all"];
      const on = spaces().find((s) => (s.machine ?? "") === name);
      if (on) run("tab.new", { space: on.id, name: "wt clean", argv });
      else run("space.new", { name: "wt clean", argv, ...(name ? { machine: name } : {}) });
    }
    this.leftAt = Date.now() - WT_EVERY + 60000; // count again once it has had a minute
  }

  nextNeeds() {
    const f = focused();
    const next = this.needs.find((n) => n.a.address !== f?.agent && n.a.address !== f?.terminal);
    const pick = next ?? this.needs[0];
    if (pick) run("agent.focus", { terminal: pick.a.address });
  }

  // The blocked agent that has waited longest, answered as its row would be; pi with no label is
  // shown instead.
  answerLongest() {
    const pick = this.needs.find((n) => n.s === "blocked");
    if (!pick) return;
    const t = terminals().find((k) => k.address === pick.a.address);
    const action = answerAction(t);
    if (action === "popup") this.openAnswer(t, "dialog");
    else run(action === "peek" ? "terminal.peek" : "agent.focus", { terminal: pick.a.address });
  }

  // `t`: the terminal as Herdr lists it; its address is where the answer goes, never the label.
  openAnswer(t, kind) {
    if (answerAction(t) !== "popup") return;
    const ask = askOf(t);
    if (!ask) return;
    // Which agent a letter goes to, from Herdr's own records: its address, the name its row shows
    // and its space. Nothing of the label is in it.
    const runner = t.program?.name || t.app || "Agent";
    const agent = agentName(t) || runner;
    const listed = agents().find((k) => k.address === t.address);
    const space = spaces().find((s) => s.id === (t.space ?? listed?.space))?.name;
    const who = [t.address, plainText(agent, 40), plainText(space, 40)].filter(Boolean).join(" · ");
    openOverlay({
      mod: "nested-answer",
      kind,
      width: 440,
      height: 360,
      props: { terminal: t.address, id: ask.id, ask: ask.questions[0], who },
    });
  }

  // D3: a blocked row's answer control, or a peek for an agent with no question to answer here.
  answerControl(a, t) {
    const action = answerAction(a);
    if (action === "none") return null;
    const peek = action === "peek";
    return h_flex()
      .id(`answer-${a.address}`)
      .flex_none()
      .h(24)
      .px(9)
      .items_center()
      .rounded(6)
      .bg(mix(t.accent, t.background, 0.45))
      .text_size(12)
      .font_medium()
      .text_color(t.foreground)
      .hover((el) => el.bg(mix(t.accent, t.background, 0.6)))
      .tooltip(peek ? "Peek at it" : action === "popup" ? "Answer here" : "Answer in the agent")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (action === "popup") this.openAnswer(a, "popup");
        else run(peek ? "terminal.peek" : "agent.focus", { terminal: a.address });
      })
      .child(peek ? "Peek" : "Answer");
  }

  toggle(set, storageKey, key) {
    if (set.has(key)) set.delete(key);
    else set.add(key);
    if (storageKey) localStorage.setItem(storageKey, JSON.stringify([...set]));
  }

  // Drag to reorder: repos among themselves, checkouts within their repo. A press on the
  // handle (a repo's tab, a checkout's bar) picks it up; the line shows where it lands.
  dragSource(el, kind, scope, id) {
    return el.on_mouse_down("left", () => {
      this.drag = { kind, scope, id, over: null };
    });
  }

  dropTarget(el, kind, scope, id, ids) {
    const d = this.drag?.kind === kind && this.drag.scope === scope ? this.drag : null;
    return el
      .when(Boolean(d) && d.id === id && Boolean(d.over) && d.over !== id, (el) => el.opacity(0.5))
      .on_mouse_move((_e, cx) => {
        const d = this.drag;
        if (d?.kind !== kind || d.scope !== scope || d.over === id) return;
        if (!d.over && id === d.id) return; // still on itself: a click so far
        d.over = id;
        cx.notify();
      })
      .on_mouse_up("left", (_e, cx) => {
        const d = this.drag;
        if (d?.kind !== kind || d.scope !== scope) return;
        this.drag = null;
        if (d.over === id && d.id !== id) this.reorder(kind, scope, ids, d.id, id);
        cx.notify();
      });
  }

  // The drop line, in the list itself rather than over it, so nothing covers it.
  marked(kind, scope, ids, els, t) {
    const d = this.drag?.kind === kind && this.drag.scope === scope ? this.drag : null;
    if (!d?.over || d.over === d.id) return els;
    const from = ids.indexOf(d.id),
      at = ids.indexOf(d.over);
    if (from < 0 || at < 0) return els;
    const out = [...els];
    out.splice(from < at ? at + 1 : at, 0, div().h(2).mx(2).flex_none().rounded(1).bg(t.accent));
    return out;
  }

  reorder(kind, scope, ids, from, to) {
    const next = ids.filter((k) => k !== from);
    const at = next.indexOf(to) + (ids.indexOf(from) < ids.indexOf(to) ? 1 : 0);
    next.splice(at, 0, from);
    if (kind === "repo") {
      const shown = new Set(next);
      this.repoOrder = [...next, ...this.repoOrder.filter((k) => !shown.has(k))];
      localStorage.setItem("order.repos", JSON.stringify(this.repoOrder));
    } else {
      this.checkoutOrder[scope] = next;
      localStorage.setItem("order.checkouts", JSON.stringify(this.checkoutOrder));
    }
  }

  // A press on an agent's row: a click until the pointer has moved SLOP, then a drag. The row's
  // own control stops its press, so it never gets here.
  grabRow(e, cx, rows, id) {
    cx.stop_propagation();
    this.rowDrag = {
      id,
      from: rows.findIndex((n) => n.a.address === id),
      ids: rows.map((n) => n.a.address),
      y: e.position.y,
      // The block's own top in the window; the others follow from their heights.
      start: e.position.y - (e.local_position?.y ?? 0),
      sizes: rows.map((n) => this.rowSizes[n.a.address] ?? 0),
      over: null,
    };
  }

  rowMove(e, cx) {
    const d = this.rowDrag;
    if (!d) return;
    // A release outside the window never arrives: the next move says no button is down.
    if (e.pressed_button !== "left") {
      this.rowDrag = null;
      if (d.over !== null) cx.notify();
      return;
    }
    if (d.over === null && Math.abs(e.position.y - d.y) < SLOP) return;
    const over = dropIndex({
      sizes: d.sizes,
      gap: 0,
      from: d.from,
      fromStart: d.start,
      pointer: e.position.y,
    });
    if (over !== d.over) {
      d.over = over;
      cx.notify();
    }
  }

  rowDrop(cx) {
    const d = this.rowDrag;
    if (!d) return;
    this.rowDrag = null;
    if (d.over === null) return; // never became a drag: the row's own click
    this.droppedAt = Date.now();
    if (d.over !== d.from) {
      this.agentOrder = landed(this.agentOrder, d.ids, d.from, d.over);
      localStorage.setItem("order.agents", JSON.stringify(this.agentOrder));
    }
    cx.notify();
  }

  // Everything drawn, in order: the repos, by host too, each repo's checkouts, each
  // checkout's agent trees, shells and settled agents; and who needs you.
  model(now) {
    const sp = spaces(),
      ps = panes(),
      list = agents(),
      all = terminals();
    const listed = new Map(list.map((a) => [a.address, a]));
    const term = new Map(all.map((k) => [k.address, k]));
    const tabs = new Map(sp.flatMap((s) => s.tabs.map((tab) => [tab.id, tab])));
    const children = new Map();
    for (const k of all) {
      if (k.state !== "live" || !k.parent || finishedBg(k) || this.expired.has(k.address)) continue;
      if (!children.has(k.parent)) children.set(k.parent, []);
      children.get(k.parent).push(k);
    }
    const nested = new Set();
    const markNested = (address, seen = new Set()) => {
      if (seen.has(address)) return;
      seen.add(address);
      for (const k of children.get(address) ?? []) {
        nested.add(k.address);
        markNested(k.address, seen);
      }
    };
    list.forEach((a) => markNested(a.address));

    const repos = new Map();
    const placeOf = new Map(); // address -> { repo, checkout }
    const visited = new Set();
    const tree = (a, depth) => {
      visited.add(a.address);
      const node = {
        a: {
          ...a,
          labels: term.get(a.address)?.labels ?? a.labels,
          report: term.get(a.address)?.report,
        },
        depth,
        helpers: [],
        kids: [],
      };
      Object.assign(node, childrenOf(node.a));
      for (const k of children.get(a.address) ?? []) {
        if (visited.has(k.address)) continue;
        const kid = { ...k, ...listed.get(k.address), labels: k.labels };
        if (isHelper(kid)) {
          visited.add(k.address);
          node.helpers.push(kid);
        } else node.kids.push(tree(kid, depth + 1));
      }
      return node;
    };
    const slot = (s, cwd) => {
      const g = this.git[JSON.stringify([s.machine ?? null, cwd])] ?? null;
      const id = g?.repo ?? JSON.stringify([s.machine ?? null, cwd || s.id]);
      if (!repos.has(id))
        repos.set(id, {
          id,
          name: g?.name ?? (base(cwd) || s.name),
          machine: s.machine ?? null,
          target: s.id,
          checkouts: new Map(),
        });
      const repo = repos.get(id);
      const key = g?.top ?? cwd ?? "";
      if (!repo.checkouts.has(key))
        repo.checkouts.set(key, {
          key: JSON.stringify([s.machine ?? null, key]),
          top: key,
          git: g,
          space: s.id,
          spaces: [],
          rows: [],
          shells: [],
          settled: [],
        });
      const checkout = repo.checkouts.get(key);
      if (!checkout.spaces.includes(s.id)) checkout.spaces.push(s.id);
      return { repo, checkout };
    };
    let waiting = false;
    for (const s of sp) {
      const home = place(s, ps);
      if (!(where(s, ps) in this.git) && now - (this.seen[s.id] ?? 0) < SETTLE_IN) {
        waiting = true;
        continue;
      }
      const ids = new Set(s.tabs.map((tab) => tab.id));
      for (const a of list) {
        if (a.space !== s.id || nested.has(a.address) || visited.has(a.address)) continue;
        const cwd = ps.find((p) => p.terminal === a.address)?.cwd || home;
        const at = slot(s, cwd);
        if (tabs.get(a.tab)?.settled) at.checkout.settled.push(a);
        else {
          const node = tree(a, 1);
          at.checkout.rows.push(node);
          const walk = (n) => {
            placeOf.set(n.a.address, at);
            n.kids.forEach(walk);
          };
          walk(node);
        }
        placeOf.set(a.address, at);
      }
      for (const p of ps) {
        if (!ids.has(p.tab) || !p.terminal || listed.has(p.terminal)) continue;
        slot(s, p.cwd || home).checkout.shells.push({
          ...p,
          space: s.id,
          tabName: tabs.get(p.tab)?.named ? tabs.get(p.tab).name : "",
          opened: term.get(p.terminal)?.created_ms ?? null,
        });
      }
    }
    this.waiting = waiting;

    const hosts = new Map();
    for (const repo of repos.values()) {
      const checkouts = [...repo.checkouts.values()];
      // As dragged, else the main checkout first, then worktrees as they first appear.
      checkouts.sort((a, b) => Number(Boolean(a.git?.linked)) - Number(Boolean(b.git?.linked)));
      ranked(checkouts, this.checkoutOrder[repo.id], (c) => c.key);
      for (const c of checkouts) ranked(c.rows, this.agentOrder, (n) => n.a.address);
      repo.checkouts = checkouts;
      const counts = {};
      const count = (n) => {
        const s = statusOf(n.a.status);
        counts[s] = (counts[s] ?? 0) + 1;
        n.kids.forEach(count);
      };
      for (const c of checkouts) c.rows.forEach(count);
      repo.counts = counts;
      repo.agents = checkouts.reduce((sum, c) => sum + c.rows.length, 0);
      if (!hosts.has(repo.machine)) hosts.set(repo.machine, []);
      hosts.get(repo.machine).push(repo);
    }
    for (const list of hosts.values()) ranked(list, this.repoOrder, (r) => r.id);
    // This computer's first, then by machine, unless dragged: one list, whatever the machine.
    const names = [...hosts.keys()].sort((a, b) =>
      a === null ? -1 : b === null ? 1 : a.localeCompare(b),
    );
    const flat = ranked(
      names.flatMap((name) => hosts.get(name)),
      this.repoOrder,
      (r) => r.id,
    );

    const needs = list
      .filter((a) => {
        const s = statusOf(a.status);
        const k = term.get(a.address) ?? a;
        return (
          (s === "blocked" || s === "done") &&
          !isHelper(k) &&
          !isHelper(a) &&
          !tabs.get(a.tab)?.settled
        );
      })
      .map((a) => ({
        a: {
          ...a,
          labels: term.get(a.address)?.labels,
          report: term.get(a.address)?.report,
        },
        s: statusOf(a.status),
        at: waitingSince(a, this.since[a.address]) ?? now,
        place: placeOf.get(a.address),
      }))
      .sort((x, y) => (x.s === y.s ? x.at - y.at : x.s === "blocked" ? -1 : 1));
    this.needs = needs;
    return { hosts, repos: flat, needs };
  }

  // Each repo's last time open, for New space to offer, newest first: stamped when it
  // opens and again when it closes.
  recordRecent(m, now) {
    const open = new Set();
    for (const repos of m.hosts.values())
      for (const r of repos) {
        const dir = r.checkouts.find((c) => c.git)?.git.repo;
        if (!dir) continue;
        const common = JSON.parse(dir)[1];
        if (common.endsWith("/.git")) open.add(JSON.stringify([r.machine, common.slice(0, -5)]));
      }
    const key = [...open].sort().join("\n");
    if (key === this.openKey || !spaces().length) return;
    const before = new Set(this.openKey ? this.openKey.split("\n") : []);
    this.openKey = key;
    const list = (shared("repos.recent") ?? []).filter((r) => r && r.folder);
    const byKey = new Map(list.map((r) => [JSON.stringify([r.machine ?? null, r.folder]), r]));
    for (const k of new Set([...open, ...before])) {
      if (!k) continue;
      const [machine, folder] = JSON.parse(k);
      byKey.set(k, { machine, folder, at: now, open: open.has(k) });
    }
    for (const [k, r] of byKey) if (!open.has(k) && r.open) byKey.set(k, { ...r, open: false });
    const next = [...byKey.values()].sort((a, b) => b.at - a.at).slice(0, 60);
    setShared("repos.recent", next);
  }

  render() {
    const t = theme();
    const now = Date.now();
    const m = this.model(now);
    this.recordRecent(m, now);
    const names = [
      ...new Set([
        ...m.hosts.keys(),
        ...this.machines.map((k) => k.name),
        ...Object.keys(this.reconnecting),
      ]),
    ]
      .filter(Boolean)
      .sort();
    const hostList = [null, ...names];
    const hue = machineHues(names, this.machineColors, HUES);
    const visible = [];
    const order = [];
    const body = narrow()
      ? this.rail(m, hostList, hue, t, order)
      : this.full(m, hostList, hue, t, now, visible, order);
    this.visible = visible;
    setAgentOrder(order);
    return body;
  }

  full(m, hostList, hue, t, now, visible, order) {
    const notices = hostList.filter(Boolean).flatMap((name) => this.notices(name, hue(name), t));
    const ids = m.repos.map((r) => r.id);
    const rows = this.marked(
      "repo",
      "",
      ids,
      m.repos.map((r) => this.repo(r, hue(r.machine), t, now, visible, order, ids)),
      t,
    );
    const shows = m.repos.map((r) => ({ spaces: r.checkouts.flatMap((c) => c.spaces) }));
    // Bring the active space into view when it, or its place in the list, changes; a row
    // already in view stays put. Not mid-drag: the drop line is a child too.
    const active = spaces().find((s) => s.active)?.id;
    const at =
      active && !this.drag && !this.rowDrag ? activeChild(shows, active, notices.length) : -1;
    if (!this.drag && !this.rowDrag && (active !== this.revealed || at !== this.revealedAt)) {
      this.revealed = active;
      this.revealedAt = at;
      if (at >= 0) this.scroll.scroll_to_item(at);
    }
    return v_flex()
      .size_full()
      .min_h(0)
      .gap(8)
      .text_size(13)
      .on_window_mouse_move((e, cx) => this.rowMove(e, cx))
      .on_window_mouse_up("left", (_e, cx) => this.rowDrop(cx))
      .child(
        v_flex()
          .id("sidebar-scroll")
          .flex_1()
          .min_h(0)
          .gap(8)
          .overflow_y_scrollbar()
          .track_scroll(this.scroll)
          // Another block growing, or the window resizing, shrinks the list and can push
          // the active space out.
          .on_size_change((_size, cx) => {
            if (this.revealedAt < 0) return;
            this.scroll.scroll_to_item(this.revealedAt);
            cx.notify();
          })
          .on_mouse_up("left", (_e, cx) => {
            if (!this.drag) return;
            this.drag = null;
            cx.notify();
          })
          .on_hover((hovered, cx) => {
            if (hovered || !this.drag) return;
            this.drag = null;
            cx.notify();
          })
          .children(notices)
          .children(rows),
      )
      .child(this.actions(t));
  }

  // `kind` is "popup" (at the pointer) from a button, "dialog" (centred) from the palette.
  openNewSpace(kind = "popup") {
    openOverlay({
      mod: "new-space",
      kind,
      width: 320,
      height: 420,
      props: {
        machines: this.machines.filter((k) => k.state === "connected").map((k) => k.name),
      },
    });
  }

  // "Open from…" for the shown space's repository; a space that is no repository has nothing to open from.
  openFromActive(kind = "popup") {
    const s = spaces().find((x) => x.active);
    const g = s ? this.git[where(s, panes())] : null;
    if (!g?.repo) return;
    const common = JSON.parse(g.repo)[1];
    const folder = common.endsWith("/.git") ? common.slice(0, -5) : g.top;
    openOverlay({
      mod: "open-from",
      kind,
      width: 300,
      height: 380,
      props: { machine: s.machine, folder, repo: g.name },
    });
  }

  // The row under the list: New space, then what is for now and then.
  actions(t) {
    const left = Object.values(this.leftBehind).reduce((sum, n) => sum + n, 0);
    return h_flex()
      .flex_none()
      .h(36)
      .px(4)
      .gap(2)
      .items_center()
      .rounded(10)
      .bg(t.background)
      .child(
        h_flex()
          .id("new-space")
          .h(28)
          .flex_none()
          .pl(7)
          .pr(10)
          .gap(8)
          .rounded(6)
          .items_center()
          .text_size(12.5)
          .font_medium()
          .text_color(t.foreground)
          .cursor_pointer()
          .hover((el) => el.bg(t.foreground + "26"))
          .tooltip("New space: a recent repo, a project or home, on any host")
          .on_click(() => this.openNewSpace())
          .child(svg(ICON("plus")).size(14).text_color(t.muted))
          .child("New space"),
      )
      .child(div().flex_1())
      .when(left > 0, (el) =>
        el.child(
          h_flex()
            .id("sidebar-clean-up")
            .h(28)
            .flex_none()
            .px(7)
            .gap(5)
            .items_center()
            .rounded(6)
            .text_size(12)
            .text_color(t.muted)
            .cursor_pointer()
            .hover((b) => b.bg(t.foreground + "26").text_color(t.foreground))
            .tooltip(
              `${left} landed ${left === 1 ? "worktree" : "worktrees"} left open. Pick which to close`,
            )
            .on_click(() => this.cleanUp())
            .child(svg(OWN("tree")).size(13))
            .child(String(left)),
        ),
      )
      .child(
        iconButton(
          t,
          {
            id: "sidebar-add-machine",
            icon: OWN("server-plus"),
            size: 14,
            tip: "Add machine",
            width: 30,
            height: 28,
          },
          () => run("mod.open", { name: "machine-add" }),
        ),
      )
      .child(
        iconButton(
          t,
          {
            id: "sidebar-settings",
            icon: ICON("settings"),
            size: 14,
            tip: "Settings",
            width: 30,
            height: 28,
          },
          () => run("app.settings"),
        ),
      );
  }

  // What is wrong with a machine, over the list and only then: each a line with its way out.
  notices(name, hue, t) {
    const repair = this.reconnecting[name];
    const machine = this.machines.find((k) => k.name === name) ?? repair?.machine;
    const connected = machine?.state === "connected";
    const rebuilt = this.rebuilt(machine) || Boolean(repair);
    const line = (kind, { text, tip, loud, action, click }) =>
      h_flex()
        .id(`machine-${kind}-${name}`)
        .h(34)
        .flex_none()
        .pl(10)
        .pr(5)
        .gap(8)
        .items_center()
        .rounded(8)
        .bg(t.background)
        .text_size(12.5)
        .text_color(loud ? soft(t.blocked, t) : t.muted)
        .when(Boolean(tip), (el) => el.tooltip(tip))
        .child(
          svg(ICON("server"))
            .size(13)
            .flex_none()
            .text_color(loud ? t.blocked : soft(hue, t)),
        )
        .child(div().flex_1().min_w(0).truncate().child(`${name} ${text}`))
        .when(Boolean(action), (el) =>
          el.child(
            h_flex()
              .id(`machine-${kind}-act-${name}`)
              .h(24)
              .flex_none()
              .px(9)
              .items_center()
              .rounded(6)
              .bg(t.selected)
              .text_size(12)
              .text_color(t.foreground)
              .cursor_pointer()
              .hover((b) => b.bg(t.foreground + "26"))
              .on_click((_e, cx) => click(cx))
              .child(action),
          ),
        );
    const out = [];
    if (rebuilt)
      out.push(
        line("connect", {
          text: repair?.error ? `didn't connect: ${repair.error}` : "was rebuilt or replaced",
          tip: repair?.error || "Another core answers at this machine's address",
          loud: true,
          action: repair?.busy ? "Connecting…" : "Connect",
          click: (cx) => this.reconnect(machine, cx),
        }),
      );
    else if (machine?.state === "needs_login") {
      const login = `hc machine login ${name}`;
      out.push(
        line("login", {
          text: "needs a login",
          tip: `Run: ${login}`,
          loud: true,
          action: this.copiedLogin === login ? "Copied" : "Copy command",
          click: (cx) => {
            cx.write_to_clipboard(login);
            this.copiedLogin = login;
            cx.notify();
          },
        }),
      );
    } else if (!connected)
      out.push(
        line("state", {
          text: `is ${(machine?.state ?? "asleep").replace(/_/g, " ")}`,
          tip: machine?.why,
        }),
      );
    else if (machines().find((k) => k.name === name)?.layout === "loading")
      out.push(line("loading", { text: "is loading…" }));
    if (machine?.keeps_running_after_logout === false)
      out.push(
        line("logout", {
          text: "stops agents when you disconnect",
          loud: true,
          action: "Fix",
          click: () => openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }),
        }),
      );
    return out;
  }

  // "New agent or shell" in a folder of the repo; `from` adds the way to another worktree.
  openAgentMenu(props) {
    openOverlay({
      mod: "repo-agent-menu",
      kind: "popup",
      width: 280,
      height: props.from ? 362 : 320,
      props,
    });
  }

  repo(r, hue, t, now, visible, order, ids) {
    const shells = r.checkouts.reduce((n, c) => n + c.shells.length, 0);
    const settled = r.checkouts.reduce((n, c) => n + c.settled.length, 0);
    const folded =
      this.foldedRepos.has(r.id) || (!r.agents && !shells && !this.openedRepos.has(r.id));
    const main = r.checkouts[0];
    // The primary checkout, where wt runs: the folder above the shared .git.
    const gitDir = r.checkouts.find((c) => c.git)?.git.repo;
    const common = gitDir ? JSON.parse(gitDir)[1] : "";
    const mainFolder = common.endsWith("/.git") ? common.slice(0, -5) : main?.top;
    const activeSpace = spaces().find((s) => s.active)?.id;
    // Folded, the repo hides the row of the active space: its tab shows it instead.
    const active = folded && r.checkouts.some((c) => c.spaces.includes(activeSpace));
    const ground = active ? t.selected : t.background;
    const tab = h_flex()
      .id(`repo-${r.id}`)
      .h(26)
      .flex_shrink(1)
      .min_w(0)
      .pr(4)
      .items_center()
      .rounded_t(8)
      .when(folded, (el) => el.rounded_b(8))
      .bg(ground)
      .cursor_pointer()
      .tooltip(`${main?.top || r.name}\non ${r.machine ?? "this computer"}`)
      .on_click((_e, cx) => {
        if (folded) {
          this.foldedRepos.delete(r.id);
          this.openedRepos.add(r.id);
        } else {
          this.foldedRepos.add(r.id);
          this.openedRepos.delete(r.id);
        }
        localStorage.setItem("repos.folded", JSON.stringify([...this.foldedRepos]));
        localStorage.setItem("repos.opened", JSON.stringify([...this.openedRepos]));
        cx.notify();
      })
      .child(
        h_flex()
          .h(26)
          .flex_none()
          .pl(10)
          .pr(9)
          .gap(6)
          .items_center()
          .rounded_tl(8)
          .when(folded, (el) => el.rounded_bl(8))
          .bg(fill(hue, t))
          .text_size(12)
          .text_color(soft(hue, t))
          .child(
            h_flex()
              .w(16)
              .flex_none()
              .justify_center()
              .child(svg(ICON(r.machine ? "server" : "monitor")).size(13)),
          )
          .when(Boolean(r.machine), (el) => el.child(r.machine)),
      )
      .child(
        div()
          .flex_shrink(1)
          .min_w(0)
          .pl(10)
          .pr(6)
          .truncate()
          .text_size(13)
          .font_semibold()
          .text_color(t.foreground)
          .child(r.name),
      )
      .child(
        iconButton(
          t,
          {
            id: `repo-add-${r.id}`,
            icon: ICON("plus"),
            tip: "New in this repo: agent, shell, worktree",
          },
          () =>
            this.openAgentMenu({
              space: r.target,
              folder: mainFolder,
              repo: r.name,
              from: gitDir ? { machine: r.machine, folder: mainFolder, repo: r.name } : null,
            }),
        ),
      );
    const head = h_flex()
      .flex_none()
      .items_end()
      .gap(8)
      .child(this.dragSource(tab, "repo", "", r.id))
      .child(div().flex_1())
      .when(folded, (el) =>
        el.child(
          h_flex()
            .flex_none()
            .h(26)
            .pr(10)
            .gap(8)
            .items_center()
            .text_size(12)
            .children(
              foldedParts(r.counts, shells, settled).map((part) =>
                div()
                  .text_color(part.state ? soft(t[part.state], t) : t.muted)
                  .child(part.text),
              ),
            ),
        ),
      );
    const box = this.dropTarget(v_flex(), "repo", "", r.id, ids)
      .id(`repo-box-${r.id}`)
      .flex_none()
      .child(head);
    const keys = r.checkouts.map((c) => c.key);
    const last = r.checkouts.length - 1;
    // A folded card is drawn too, behind a height of 0, so that it can slide both ways. Its
    // agents are out of the agent keys' order and its PRs are not asked for.
    const [seen, keyed] = folded ? [[], []] : [visible, order];
    const height = folded ? 0 : this.cardSizes[r.id];
    return box.child(
      div()
        .id(`repo-fold-${r.id}`)
        .flex_none()
        .overflow_hidden()
        .when(height !== undefined, (el) => el.h(height))
        .transition("height", { duration: FOLD_MS, easing: "ease-out" })
        .child(
          // Its own id: without one the kit keeps the last size by place in the list, so a
          // card that shrinks as a repo above it goes can match the old size of the card that
          // held its place, report nothing and keep its old height as a gap.
          v_flex()
            .id(`repo-card-${r.id}`)
            .flex_none()
            .rounded(8)
            .rounded_tl(0)
            .bg(t.background)
            .on_size_change((size, cx) => {
              if (this.cardSizes[r.id] === size.height) return;
              this.cardSizes[r.id] = size.height;
              cx.notify();
            })
            .children(
              this.marked(
                "checkout",
                r.id,
                keys,
                r.checkouts.map((c, i) =>
                  this.card(r, c, hue, t, now, seen, keyed, keys, {
                    first: i === 0,
                    last: i === last,
                  }),
                ),
                t,
              ),
            ),
        ),
    );
  }

  // One checkout: its bar over its rows. Nothing clips a child to its parent's corners, so the
  // first bar and the last row of a repo round their own.
  card(r, c, hue, t, now, visible, order, keys, { first, last }) {
    const g = c.git;
    const id = `card-${c.key}`;
    const pr = g ? this.prs[c.key] : null;
    if (g && !NO_PR.has(g.branch))
      visible.push({ key: c.key, on: r.machine, top: g.top, branch: g.branch });
    const name = g ? g.branch : shortHome(c.top) || r.name;
    const line = h_flex()
      .id(`line-${c.key}`)
      .h(29)
      .flex_none()
      .pl(10)
      .pr(4)
      .gap(8)
      .items_center()
      .bg(fill(hue, t))
      .border_b(1)
      .border_color(t.background)
      .when(first, (el) => el.rounded_tr(8))
      .tooltip(
        g
          ? `${g.branch} · ${g.linked ? g.top : `${r.name} (main checkout)`}\n${gitTip(g)}\nLine counts compare tracked files against HEAD, including staged and unstaged changes.`
          : c.top || r.name,
      )
      .child(
        h_flex()
          .w(16)
          .h(18)
          .flex_none()
          .justify_center()
          .items_center()
          .child(
            g?.linked
              ? svg(OWN("tree"))
                  .size(15)
                  .text_color(mix(PINE, t.foreground, 0.85))
              : svg(ICON(g ? "git-branch" : "folder"))
                  .size(11)
                  .text_color(soft(hue, t)),
          ),
      )
      .child(
        div()
          .flex_shrink(1)
          .min_w(0)
          .truncate()
          .text_size(12)
          .font_semibold()
          .text_color(t.foreground)
          .child(name),
      )
      .when(Boolean(g) && (g.ahead > 0 || g.behind > 0), (el) => el.child(commitBits(g, t)))
      .child(div().flex_1())
      .when(Boolean(g), (el) => el.child(lineBits(g, t)))
      .when(Boolean(pr), (el) => el.child(prChip(pr, t)))
      .child(
        h_flex()
          .flex_none()
          .child(
            iconButton(
              t,
              { id: `add-${c.key}`, icon: ICON("plus"), tip: "New agent or shell here" },
              () =>
                this.openAgentMenu({ space: c.space, folder: c.top, repo: `${r.name} · ${name}` }),
            ),
          )
          .child(
            iconButton(
              t,
              { id: `open-${c.key}`, icon: OWN("open"), size: 11, tip: "Open in…" },
              () => {
                const machine = this.machines.find((k) => k.name === r.machine);
                openOverlay({
                  mod: "open-in",
                  kind: "popup",
                  width: 230,
                  height: 230,
                  props: {
                    machine: r.machine,
                    host: machine?.host ?? machine?.target ?? r.machine,
                    distro: distroOf(machine) ?? null,
                    folder: c.top,
                    branch: g?.branch ?? null,
                    space: c.space,
                    pr: pr ? { number: pr.number, url: pr.url } : null,
                  },
                });
              },
            ),
          ),
      );
    // Top-level rows drag among themselves, each with its helpers and sub-agents; while one
    // is held the others are drawn as if it had already landed.
    const rd = this.rowDrag;
    const dragging = rd?.over != null && c.rows[rd.from]?.a.address === rd.id;
    const shown = dragging ? moved(c.rows, rd.from, rd.over) : c.rows;
    const rows = [];
    const under = c.shells.length + c.settled.length > 0; // something follows the agents
    const add = (n, into, grab) => {
      order.push(n.a.address);
      into.push((end) => this.agentRow(n, t, now, { grab, end }));
      if (this.open.has(`chip-${n.a.address}`)) {
        for (const c of n.children)
          into.push((end) => this.childRow(c, n.a, n.depth + 1, t, now, end));
        for (const k of n.helpers) into.push((end) => this.helperRow(k, n.depth + 1, t, end));
      }
      n.kids.forEach((k) => add(k, into));
    };
    const bottom = last && !under ? shown.at(-1)?.a.address : null;
    for (const n of shown) {
      const address = n.a.address;
      const inner = [];
      add(n, inner, (e, cx) => this.grabRow(e, cx, c.rows, address));
      rows.push(
        v_flex()
          .id(`block-${address}`)
          .flex_none()
          .when(dragging && rd.id === address, (el) => el.opacity(0.6))
          .on_size_change((size) => {
            this.rowSizes[address] = size.height;
          })
          .children(inner.map((row, i) => row(address === bottom && i === inner.length - 1))),
      );
    }
    const extra = (kind, count, label, icon, items, end) => {
      const key = `${kind}-${c.key}`;
      const open = this.open.has(key);
      return [
        h_flex()
          .id(key)
          .h(26)
          .flex_none()
          .pl(10)
          .pr(9)
          .gap(8)
          .items_center()
          .when(end && !open, (el) => el.rounded_b(8))
          .text_size(11.5)
          .text_color(t.muted)
          .cursor_pointer()
          .hover((el) => el.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => {
            this.toggle(this.open, null, key);
            cx.notify();
          })
          .child(
            h_flex()
              .w(16)
              .flex_none()
              .justify_center()
              .child(svg(ICON(icon)).size(11)),
          )
          .child(`${count} ${label}`)
          .child(div().flex_1())
          .child(svg(ICON(open ? "chevron-down" : "chevron-right")).size(10)),
        ...(open ? items() : []),
      ];
    };
    return this.dropTarget(v_flex(), "checkout", r.id, c.key, keys)
      .id(id)
      .flex_none()
      .child(this.dragSource(line, "checkout", r.id, c.key))
      .children(rows)
      .when(c.shells.length > 0, (el) =>
        el.children(
          c.shells.map((p, i) =>
            this.shellRow(p, t, now, last && !c.settled.length && i === c.shells.length - 1),
          ),
        ),
      )
      .when(c.settled.length > 0, (el) =>
        el.children(
          extra(
            "settled",
            c.settled.length,
            "settled",
            "check",
            () =>
              c.settled.map((a, i) =>
                this.agentRow({ a, depth: 1, helpers: [], kids: [], settled: true }, t, now, {
                  end: last && i === c.settled.length - 1,
                }),
              ),
            last,
          ),
        ),
      );
  }

  // Two lines: the name, then its state and since when, or what it says. A sub-agent and a
  // settled one keep to one.
  agentRow(n, t, now, { grab = null, end = false } = {}) {
    const { a, depth, helpers } = n;
    const kids = n.children ?? [];
    const on = shows(a.address);
    const status = statusOf(a.status);
    const tone = status;
    const sub = depth > 1;
    const runner = a.program?.name || a.app || "Agent";
    const name = agentName(a) || runner;
    const label = { blocked: "Needs you", done: "Finished", working: "Working", idle: "Idle" }[
      status
    ];
    const since = waitingSince(a, this.since[a.address]);
    const counts = childCounts(kids, n.more);
    const failed = helpers.filter(failedBg).length + counts.failed;
    const running = helpers.some((k) => k.status === "working") || counts.working > 0;
    const bgs = helpers.length;
    const chipKey = `chip-${a.address}`;
    const answer = n.settled ? null : this.answerControl(a, t);
    const small = sub || n.settled;
    const ask = answer && answerAction(a) === "popup" ? askOf(a) : null;
    const line = agentLine({
      status,
      label,
      msg: plainText(ask?.questions[0].question ?? a.report?.msg, 160),
      since,
      now,
    });
    return h_flex()
      .id(`agent-${a.address}`)
      .h(small ? 26 : 40)
      .flex_none()
      .pl(10 + (depth - 1) * 16)
      .pr(9)
      .gap(8)
      .items_center()
      .when(end, (el) => el.rounded_b(8))
      .when(on, (el) => el.bg(t.selected))
      .hover((el) => el.bg(on ? t.selected : t.hover))
      .cursor_pointer()
      .tooltip(`${[...new Set([runner, name])].join(" · ")} · ${label}`)
      .when(Boolean(grab), (el) => el.on_mouse_down("left", grab))
      .on_click(() => {
        // A drop ends over the row it moved to, which Herdr can count as a click on it.
        if (Date.now() - this.droppedAt < 300) return;
        run("agent.focus", { terminal: a.address });
      })
      .when(Boolean(a.pane), (el) =>
        el.on_mouse_down("right", () =>
          openOverlay({
            mod: "menu",
            kind: "popup",
            width: 220,
            height: 260,
            props: { tab: "pane", target: { pane: a.pane, terminal: a.address } },
          }),
        ),
      )
      .child(
        h_flex()
          .w(16)
          .h(small ? 26 : 25) // level with the name, not with both lines
          .flex_none()
          .when(!small, (el) => el.self_start())
          .justify_center()
          .items_center()
          .tooltip(runner)
          .child(pic(t, a, small ? 12 : 15)),
      )
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .child(
            div()
              .truncate()
              .text_size(small ? 12 : 13)
              .line_height("18px")
              .when(!small, (el) => el.font_medium())
              .text_color(small ? t.muted : t.foreground)
              .child(name),
          )
          .when(!small, (el) =>
            el.child(
              div()
                .truncate()
                .text_size(11.5)
                .line_height("15px")
                .text_color(status === "idle" ? t.muted : soft(t[tone] ?? t.dim, t))
                .child(line),
            ),
          ),
      )
      .when(Boolean(answer), (el) => el.child(answer))
      .when(helpers.length + kids.length > 0, (el) =>
        el.child(
          h_flex()
            .id(chipKey)
            .flex_none()
            .h(16)
            .px(6)
            .gap(4)
            .items_center()
            .rounded(8)
            .bg(failed ? t.ansi9 + "1F" : t.selected)
            .text_size(10)
            .text_color(failed ? t.ansi9 : t.dim)
            .tooltip(
              [
                ...kids.map((c) => `${c.name} · ${childRow(c).label}`),
                ...(n.more ? [`and ${n.more} more`] : []),
                ...helpers.map((k) => clean(k.title) || k.address),
              ].join("\n"),
            )
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => {
              cx.stop_propagation();
              this.toggle(this.open, null, chipKey);
              cx.notify();
            })
            .when(running, (el) => el.child(svg(ICON("spinner")).size(9).spin(900)))
            .child(
              [
                counts.total && `${counts.total} ${counts.total === 1 ? "agent" : "agents"}`,
                bgs && `${bgs} bg`,
                failed && `${failed} failed`,
              ]
                .filter(Boolean)
                .join(" · "),
            ),
        ),
      )
      .child(
        h_flex()
          .flex_none()
          .w(14)
          .justify_center()
          .when(sub && tone !== "blocked", (m) => m.opacity(0.55))
          .tooltip(label ?? "")
          .child(mark(t, tone, sub ? 6 : 7)),
      );
  }

  // A subagent, shown when its parent's chip is open: its name, what it is doing (or was asked)
  // under it, its state's mark. It is no terminal of its own: a click shows the parent.
  childRow(c, parent, depth, t, now, end = false) {
    const row = childRow(c);
    const working = c.state === "working";
    return h_flex()
      .id(`child-${parent.address}-${c.id}`)
      .h(row.line ? 38 : 26)
      .flex_none()
      .pl(10 + (depth - 1) * 16)
      .pr(9)
      .gap(8)
      .items_center()
      .when(end, (el) => el.rounded_b(8))
      .hover((el) => el.bg(t.hover))
      .cursor_pointer()
      .tooltip(row.tooltip)
      .on_click(() => run("agent.focus", { terminal: parent.address }))
      .child(svg(ICON("layers")).size(11).flex_none().text_color(t.dim))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .child(
            div().truncate().text_size(12).line_height("16px").text_color(t.muted).child(c.name),
          )
          .when(Boolean(row.line), (el) =>
            el.child(
              div().truncate().text_size(11).line_height("14px").text_color(t.dim).child(row.line),
            ),
          ),
      )
      .when(working && c.since !== null, (el) =>
        el.child(
          div()
            .flex_none()
            .text_size(10)
            .text_color(t.dim)
            .child(span(Math.max(0, now - c.since))),
        ),
      )
      .child(
        h_flex()
          .flex_none()
          .w(14)
          .justify_center()
          .tooltip(row.label)
          .when(row.tone !== "blocked", (m) => m.opacity(0.55))
          .child(mark(t, row.tone, 5)),
      );
  }

  // A bg task, shown when its parent's chip is open: a command, so monospace.
  helperRow(k, depth, t, end = false) {
    const status = statusOf(k.status);
    return h_flex()
      .id(`helper-${k.address}`)
      .h(24)
      .flex_none()
      .pl(10 + (depth - 1) * 16)
      .pr(9)
      .gap(8)
      .items_center()
      .when(end, (el) => el.rounded_b(8))
      .hover((el) => el.bg(t.hover))
      .cursor_pointer()
      .tooltip(clean(k.title) || k.address)
      .on_click(() => run("terminal.peek", { terminal: k.address }))
      .child(svg(ICON("terminal")).size(11).flex_none().text_color(t.dim))
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(11)
          .font_family(settings().font_family ?? "JetBrains Mono")
          .text_color(t.dim)
          .child(clean(k.title) || k.address),
      )
      .child(
        h_flex()
          .flex_none()
          .w(14)
          .justify_center()
          .when(status !== "blocked", (m) => m.opacity(0.55))
          .child(mark(t, status, 5)),
      );
  }

  // As tall and as bright as an agent: what runs here usually matters as much.
  shellRow(p, t, now, end) {
    const busy = Boolean(p.program) && !p.program.shell;
    const open = p.opened === null ? "" : span(now - p.opened);
    const line = [busy ? "Running" : "Shell", open && `open ${open}`].filter(Boolean).join(" · ");
    const on = focused()?.terminal === p.terminal;
    return h_flex()
      .id(`shell-${p.terminal}`)
      .h(40)
      .flex_none()
      .pl(10)
      .pr(6)
      .gap(8)
      .items_center()
      .when(end, (el) => el.rounded_b(8))
      .when(on, (el) => el.bg(t.selected))
      .hover((el) => el.bg(on ? t.selected : t.hover))
      .cursor_pointer()
      .tooltip(p.cwd ?? "")
      .on_click(() => run("pane.focus", { terminal: p.terminal }))
      .on_mouse_down("right", () =>
        openOverlay({
          mod: "menu",
          kind: "popup",
          width: 220,
          height: 260,
          props: { tab: "pane", target: { pane: p.pane, terminal: p.terminal } },
        }),
      )
      .child(
        h_flex()
          .w(16)
          .h(25)
          .flex_none()
          .self_start()
          .justify_center()
          .items_center()
          .child(svg(ICON("terminal")).size(14).text_color(t.foreground)),
      )
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .child(
            div()
              .truncate()
              .text_size(13)
              .line_height("18px")
              .font_medium()
              .text_color(t.foreground)
              .child(p.tabName || shellName(clean(p.title)) || p.program?.name || "Shell"),
          )
          .child(
            div().truncate().text_size(11.5).line_height("15px").text_color(t.muted).child(line),
          ),
      )
      .child(
        div()
          .id(`shell-close-${p.terminal}`)
          .size(18)
          .flex()
          .items_center()
          .justify_center()
          .rounded(4)
          .text_color(t.dim)
          .hover((b) => b.bg(t.selected).text_color(t.foreground))
          .tooltip("Close")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => {
            cx.stop_propagation();
            run("pane.close", { pane: p.pane });
          })
          .child(svg(ICON("x")).size(10)),
      );
  }

  // The narrow sidebar: a cell per agent under each host's tile, a dot for its state.
  rail(m, hostList, hue, t, order) {
    const cell = (a, sub) => {
      const on = shows(a.address);
      const status = statusOf(a.status);
      return h_flex()
        .id(`rail-${a.address}`)
        .relative()
        .w(32)
        .h(sub ? 24 : 28)
        .flex_none()
        .rounded(6)
        .justify_center()
        .items_center()
        .when(on, (el) => el.bg(t.selected))
        .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
        .tooltip(agentName(a) || a.program?.name || a.address)
        .on_click(() => run("agent.focus", { terminal: a.address }))
        .child(pic(t, a, sub ? 11 : 14))
        .child(
          div()
            .absolute()
            .right(3)
            .bottom(3)
            .size(6)
            .rounded(3)
            .bg(t[status] ?? t.dim),
        );
    };
    const cells = [];
    for (const name of hostList) {
      const repos = m.hosts.get(name) ?? [];
      if (!repos.length) continue;
      cells.push(
        h_flex()
          .size(22)
          .mt(6)
          .flex_none()
          .rounded(6)
          .bg(hue(name) + "2E")
          .items_center()
          .justify_center()
          .tooltip(name ?? "This computer")
          .child(
            svg(ICON(name ? "server" : "monitor"))
              .size(12)
              .text_color(hue(name)),
          ),
      );
      const add = (n) => {
        order.push(n.a.address);
        cells.push(cell(n.a, n.depth > 1));
        n.kids.forEach(add);
      };
      for (const r of repos) for (const c of r.checkouts) c.rows.forEach(add);
    }
    return v_flex()
      .size_full()
      .min_h(0)
      .gap(8)
      .items_center()
      .child(
        div()
          .id("rail-new-space")
          .size(30)
          .flex_none()
          .flex()
          .items_center()
          .justify_center()
          .rounded(7)
          .border(1)
          .border_color(t.selected)
          .bg(t.background)
          .text_color(t.muted)
          .hover((s) => s.text_color(t.foreground))
          .tooltip("New space")
          .on_click(() => this.openNewSpace())
          .child(svg(ICON("plus")).size(14)),
      )
      .child(
        v_flex()
          .id("rail-scroll")
          .flex_1()
          .min_h(0)
          .gap(2)
          .items_center()
          .overflow_y_scrollbar()
          .children(cells),
      )
      .child(this.railActions(t));
  }

  railActions(t) {
    return v_flex()
      .flex_none()
      .h(76)
      .p(4)
      .gap(8)
      .rounded(10)
      .bg(t.background)
      .border(1)
      .border_color(t.border)
      .children(
        [
          {
            id: "sidebar-settings",
            icon: ICON("settings"),
            label: "Settings",
            action: () => run("app.settings"),
          },
          {
            id: "sidebar-add-machine",
            icon: OWN("server-plus"),
            label: "Add machine",
            action: () => run("mod.open", { name: "machine-add" }),
          },
        ].map((item) =>
          h_flex()
            .id(item.id)
            .h(32)
            .flex_none()
            .items_center()
            .justify_center()
            .rounded(6)
            .text_color(t.muted)
            .hover((el) => el.bg(t.hover).text_color(t.foreground))
            .cursor_pointer()
            .tooltip(item.label)
            .on_click(item.action)
            .child(svg(item.icon).size(14).flex_none()),
        ),
      );
  }
}
