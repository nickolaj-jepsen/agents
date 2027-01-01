#!/usr/bin/env python3
"""Where the time went in GitHub Actions runs that already happened.

Without --run it reads a repository's latest completed runs and prints, per workflow:
how often it is red, the wait of a green run and of a red one (the time to red), how long
jobs queue for a runner, each job with when it ends (the last to end sets the wait), each
step's spread across runs, and which steps fail.

With --run ID it reads one run's logs and prints, under each slow step, the longest
stretches in which the log said nothing, with the line printed before each: that line
names what was running.

A step whose min and max are far apart is usually a cache: min is the hit, max the miss.

Reads only, through the `gh` CLI, which must be signed in. Run it in the repository, or
pass --repo OWNER/NAME.
"""

import argparse
import json
import re
import statistics
import subprocess
import sys
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from urllib.parse import urlencode

# Colour codes, raw or as `gh` prints them once it has made them safe (`^[`).
ANSI = re.compile(r"(?:\x1b|\^\[)\[[0-9;?]*[A-Za-z]")
STAMP = re.compile(r"^\ufeff?(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?)Z ?(.*)$")
RED = {"failure", "timed_out", "startup_failure"}


def gh(path, repo):
    path = path.replace("{repo}", repo or "{owner}/{repo}")
    try:
        done = subprocess.run(
            ["gh", "api", path], capture_output=True, text=True, check=False
        )
    except FileNotFoundError:
        sys.exit(
            "gh CLI not found in PATH. Install and authenticate `gh`, or time the commands locally."
        )
    if done.returncode != 0:
        sys.exit(
            f"gh api {path}: {done.stderr.strip() or done.stdout.strip()}\n"
            "No history to read from here. Pass --repo OWNER/NAME, or time the commands locally."
        )
    return json.loads(done.stdout)


def job_log(job_id, repo):
    command = ["gh", "run", "view", "--log", "--job", str(job_id)]
    if repo:
        command += ["--repo", repo]
    try:
        done = subprocess.run(command, capture_output=True, text=True, check=False)
    except FileNotFoundError:
        sys.exit(
            "gh CLI not found in PATH. Install and authenticate `gh`, or time the commands locally."
        )
    if done.returncode != 0:
        sys.exit(
            f"{' '.join(command)}: {done.stderr.strip()} (logs are kept for a limited time)"
        )
    return done.stdout


def said(text):
    """Whether a log line says something: not blank, not the runner's own fold markers."""
    return bool(text) and not text.startswith(("##[endgroup]", "[command]"))


def when(text):
    """An API or log timestamp as a datetime; None for a step that never ran."""
    if not text:
        return None
    head, _, fraction = text.rstrip("Z").partition(".")
    return datetime.fromisoformat(f"{head}.{(fraction + '000000')[:6]}")


def seconds(start, end):
    a, b = when(start), when(end)
    return (b - a).total_seconds() if a and b else None


def clock(value):
    if value is None:
        return "-"
    value = round(value)
    if value < 60:
        return f"{value}s"
    if value < 3600:
        return f"{value // 60}m{value % 60:02d}s"
    return f"{value // 3600}h{value % 3600 // 60:02d}m"


def p90(values):
    ordered = sorted(values)
    return ordered[min(len(ordered) - 1, round(0.9 * (len(ordered) - 1)))]


def spread(values):
    return (
        f"{clock(min(values)):>7} {clock(statistics.median(values)):>7}"
        f" {clock(p90(values)):>7} {clock(max(values)):>7}"
    )


def jobs_of(run_id, repo):
    return gh(f"repos/{{repo}}/actions/runs/{run_id}/jobs?per_page=100", repo)["jobs"]


def history(args):
    # Workflow matching and cancelled/skipped filtering happen after the page arrives,
    # so always request a full page before slicing to args.limit.
    params = {"status": "completed", "per_page": 100}
    for key in ("branch", "event"):
        if value := getattr(args, key):
            params[key] = value
    query = f"repos/{{repo}}/actions/runs?{urlencode(params)}"
    runs = gh(query, args.repo)["workflow_runs"]
    if args.workflow:
        runs = [
            r for r in runs if args.workflow.lower() in (r["name"] or r["path"]).lower()
        ]
    runs = [r for r in runs if r["conclusion"] in RED | {"success"}][: args.limit]
    if not runs:
        sys.exit(
            "no completed runs match: nothing to measure here, so time the commands locally"
        )
    with ThreadPoolExecutor(8) as pool:
        for run, jobs in zip(
            runs, pool.map(lambda r: jobs_of(r["id"], args.repo), runs)
        ):
            run["jobs"] = [j for j in jobs if j["conclusion"] != "skipped"]

    by_workflow = defaultdict(list)
    for run in runs:
        by_workflow[run["name"] or run["path"]].append(run)
    days = sorted(r["created_at"][:10] for r in runs)
    print(
        f"{len(runs)} runs, {days[0]} to {days[-1]}. Columns of seconds: min median p90 max."
    )
    few = []
    for name, group in by_workflow.items():
        if len(group) >= 3 or args.workflow:
            workflow(name, group)
        else:
            few.append(f"{name} ({len(group)})")
    if few:
        print(f"\nUnder 3 runs, not shown (name one with --workflow): {'; '.join(few)}")


def workflow(name, runs):
    green = [r for r in runs if r["conclusion"] == "success"]
    red = [r for r in runs if r["conclusion"] in RED]
    events = ", ".join(
        f"{n} {e}" for e, n in Counter(r["event"] for r in runs).most_common()
    )
    again = sum(1 for r in runs if (r.get("run_attempt") or 1) > 1)
    rerun = f", {again} re-run by hand (a flaky check?)" if again else ""
    print(f"\n== {name}: {len(runs)} runs ({events}), {len(red)} red{rerun}")

    def wall(run):
        ends = [j["completed_at"] for j in run["jobs"] if j["completed_at"]]
        return seconds(run.get("run_started_at"), max(ends)) if ends else None

    for label, group in (("green", green), ("red", red)):
        walls = [w for w in map(wall, group) if w is not None]
        if walls:
            print(f"  wait, {label:<5} {spread(walls)}")
    queued = [
        q
        for r in runs
        for j in r["jobs"]
        if (q := seconds(j["created_at"], j["started_at"])) is not None
    ]
    if queued:
        print(f"  queue per job {spread(queued)}")

    # A job's and a step's own time is taken from green runs, so a run cut short by a failure
    # does not pass for a fast one. Without a green run, every run counts and the line says so.
    basis = green or runs
    note = "" if green else " (no green run: times are of runs cut short)"
    job_time, job_end, step_time, runner = (
        defaultdict(list),
        defaultdict(list),
        defaultdict(list),
        {},
    )
    for run in basis:
        for job in run["jobs"]:
            took = seconds(job["started_at"], job["completed_at"])
            if took is None:
                continue
            job_time[job["name"]].append(took)
            end = seconds(run.get("run_started_at"), job["completed_at"])
            if end is not None:
                job_end[job["name"]].append(end)
            runner[job["name"]] = ",".join(job.get("labels") or [])
            for step in job.get("steps") or []:
                took = seconds(step.get("started_at"), step.get("completed_at"))
                if took is not None and step["conclusion"] == "success":
                    step_time[job["name"], step["name"]].append(took)

    print(f"  jobs{note}")
    last = max(
        (j for j, ends in job_end.items() if ends),
        key=lambda j: statistics.median(job_end[j]),
        default=None,
    )
    for job in sorted(job_time, key=lambda j: -statistics.median(job_time[j])):
        mark = "  <- ends last" if job == last and len(job_time) > 1 else ""
        ends_at = statistics.median(job_end[job]) if job_end[job] else None
        print(
            f"    {spread(job_time[job])}  n={len(job_time[job]):<3} ends at"
            f" {clock(ends_at):>6}  {job} [{runner[job]}]{mark}"
        )
    for job in sorted(job_time, key=lambda j: -statistics.median(job_time[j])):
        steps = {s: v for (j, s), v in step_time.items() if j == job and max(v) >= 3}
        if not steps:
            continue
        print(f"  steps of {job}")
        for step in sorted(steps, key=lambda s: -statistics.median(steps[s]))[:12]:
            low, high = min(steps[step]), max(steps[step])
            mark = (
                "  <- cache? hit and miss"
                if high >= 3 * max(low, 1) and high - low >= 20
                else ""
            )
            print(
                f"    {spread(steps[step])}  n={len(steps[step]):<3} {step[:70]}{mark}"
            )

    failed = defaultdict(list)
    for run in red:
        for job in run["jobs"]:
            for step in job.get("steps") or []:
                if step["conclusion"] in RED:
                    at = seconds(run.get("run_started_at"), step.get("completed_at"))
                    failed[job["name"], step["name"]].append(at or 0)
    if failed:
        print("  red at (count, median time into the run)")
        for (job, step), at in sorted(failed.items(), key=lambda item: -len(item[1])):
            print(
                f"    {len(at):>3}  {clock(statistics.median(at)):>7}  {job} / {step[:60]}"
            )


def one_run(args):
    run = gh(f"repos/{{repo}}/actions/runs/{args.run}", args.repo)
    print(
        f"run {run['id']}: {run['name']}, {run['event']} on {run['head_branch']}, {run['conclusion']}"
    )
    for job in jobs_of(args.run, args.repo):
        took = seconds(job["started_at"], job["completed_at"])
        if job["conclusion"] == "skipped" or took is None:
            continue
        if args.job and args.job.lower() not in job["name"].lower():
            continue
        queued = seconds(job["created_at"], job["started_at"])
        print(
            f"\n== {job['name']}: {clock(took)}, queued {clock(queued)}, {job['conclusion']}"
        )
        steps = [
            s
            for s in job.get("steps") or []
            if s.get("started_at") and s.get("completed_at")
        ]
        slow = [
            s
            for s in steps
            if seconds(s["started_at"], s["completed_at"]) >= args.min_step
        ]
        if not slow:
            continue
        lines = []
        for line in job_log(job["id"], args.repo).splitlines():
            # `gh run view --log` prefixes each line with the job and step names.
            found = STAMP.match(line.rsplit("\t", 1)[-1])
            if found:
                lines.append((when(found[1]), ANSI.sub("", found[2]).strip()))
        # The API gives a step's start to the second, so a step holds the lines from the second
        # it started in to the one the next step started in.
        for index, step in enumerate(steps):
            if step not in slow:
                continue
            start = when(step["started_at"])
            end = (
                when(steps[index + 1]["started_at"]) if index + 1 < len(steps) else None
            )
            inside = [
                (t, text)
                for t, text in lines
                if t >= start and (end is None or t < end)
            ]
            took = seconds(step["started_at"], step["completed_at"])
            print(f"  {clock(took):>7}  {step['name'][:80]}  ({len(inside)} log lines)")
            gaps = sorted(
                (
                    ((inside[i + 1][0] - inside[i][0]).total_seconds(), i)
                    for i in range(len(inside) - 1)
                ),
                reverse=True,
            )
            for gap, i in gaps[: args.gaps]:
                if gap < args.min_gap:
                    break
                # Many tools print a task's output when it ends, so the line after the
                # silence names the work as often as the line before it does.
                before = next((t for _, t in reversed(inside[: i + 1]) if said(t)), "")
                after = next((t for _, t in inside[i + 1 :] if said(t)), "")
                print(f"      {clock(gap):>6} silent  after: {before[:90]}")
                print(f"      {'':>6}        before: {after[:90]}")


def main():
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument(
        "--repo", help="OWNER/NAME; default: the repository of the current directory"
    )
    parser.add_argument(
        "--limit", type=int, default=50, help="runs to read (default 50, at most 100)"
    )
    parser.add_argument(
        "--workflow", help="only workflows whose name or path contains this"
    )
    parser.add_argument("--branch", help="only runs on this branch")
    parser.add_argument(
        "--event", help="only runs of this event: push, pull_request, schedule, ..."
    )
    parser.add_argument("--run", help="read one run's logs instead of the history")
    parser.add_argument("--job", help="with --run: only jobs whose name contains this")
    parser.add_argument(
        "--gaps", type=int, default=8, help="with --run: silences listed per step"
    )
    parser.add_argument(
        "--min-gap", type=float, default=5, help="with --run: shortest silence listed"
    )
    parser.add_argument(
        "--min-step", type=float, default=30, help="with --run: shortest step read"
    )
    args = parser.parse_args()
    one_run(args) if args.run else history(args)


if __name__ == "__main__":
    main()
