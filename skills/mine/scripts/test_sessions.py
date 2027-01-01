"""Unit tests for transcript parsing, condensation, and filtering in sessions.py."""

import argparse
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent))
import sessions  # noqa: E402


def _write_agy_log(base: Path, conv_id: str, records: list[dict]) -> Path:
    log = base / conv_id / ".system_generated" / "logs" / "transcript.jsonl"
    log.parent.mkdir(parents=True, exist_ok=True)
    log.write_text("\n".join(json.dumps(r) for r in records) + "\n")
    return log


def test_parse_agy_extracts_prompts_tools_and_skills(tmp_path: Path) -> None:
    log = _write_agy_log(
        tmp_path,
        "conv-123",
        [
            {
                "step_index": 0,
                "source": "USER_EXPLICIT",
                "type": "USER_INPUT",
                "created_at": "2026-12-19T23:00:00Z",
                "content": "<USER_REQUEST>\nFix the parser\n</USER_REQUEST>\n<ADDITIONAL_METADATA>x</ADDITIONAL_METADATA>",
            },
            {
                "step_index": 1,
                "source": "MODEL",
                "type": "PLANNER_RESPONSE",
                "created_at": "2026-12-19T23:00:01Z",
                "content": "Checking files.",
                "tool_calls": [
                    {
                        "name": "read_file",
                        "args": {
                            "Path": json.dumps("/home/nickolaj/dev/agents/README.md"),
                        },
                    },
                    {
                        "name": "read_file",
                        "args": {
                            "Path": json.dumps(
                                "/home/nickolaj/.gemini/config/skills/mine/SKILL.md"
                            ),
                        },
                    },
                    {
                        "name": "run_command",
                        "args": {
                            "CommandLine": json.dumps(
                                "pytest skills/mine/scripts/test_sessions.py"
                            ),
                        },
                    },
                    {
                        "name": "edit_file",
                        "args": {
                            "Path": json.dumps(
                                "/home/nickolaj/dev/agents/skills/mine/scripts/sessions.py"
                            ),
                        },
                    },
                ],
            },
            {
                "step_index": 2,
                "source": "MODEL",
                "type": "GENERIC",
                "created_at": "2026-12-19T23:00:02Z",
                "content": "Command failed to run: boom",
            },
        ],
    )

    parsed = sessions.parse_agy("agy", str(log))
    assert parsed.id == "conv-123"
    assert parsed.cwd == "/home/nickolaj/dev/agents"
    assert [e["text"] for e in parsed.events if e["kind"] == "prompt"] == [
        "Fix the parser"
    ]
    assert [e["name"] for e in parsed.events if e["kind"] == "skill"] == ["mine"]
    calls = [e for e in parsed.events if e["kind"] == "call"]
    assert all(c.get("call_id") for c in calls)
    assert calls[0]["input"]["Path"] == "/home/nickolaj/dev/agents/README.md"
    assert (
        calls[2]["input"]["CommandLine"]
        == "pytest skills/mine/scripts/test_sessions.py"
    )
    errors = [e for e in parsed.events if e["kind"] == "result" and e["error"]]
    assert len(errors) == 1
    assert errors[0]["call_id"] == calls[2]["call_id"]
    assert errors[0]["denial"] is None


def test_condense_on_agy_events_pairs_errors_without_keyerror(tmp_path: Path) -> None:
    log = _write_agy_log(
        tmp_path,
        "conv-err",
        [
            {
                "step_index": 0,
                "source": "USER_EXPLICIT",
                "type": "USER_INPUT",
                "created_at": "2026-12-20T10:00:00Z",
                "content": "<USER_REQUEST>\nRun tests\n</USER_REQUEST>",
            },
            {
                "step_index": 1,
                "source": "MODEL",
                "type": "PLANNER_RESPONSE",
                "created_at": "2026-12-20T10:00:01Z",
                "content": "Running pytest.",
                "tool_calls": [
                    {
                        "name": "run_command",
                        "args": {"CommandLine": json.dumps("pytest")},
                    },
                    {
                        "name": "ask_question",
                        "args": {
                            "questions": json.dumps(
                                [{"question": "Continue?", "options": ["Yes", "No"]}]
                            )
                        },
                    },
                ],
            },
            {
                "step_index": 2,
                "source": "MODEL",
                "type": "GENERIC",
                "created_at": "2026-12-20T10:00:02Z",
                "content": (
                    "Created At: 2026-12-20T11:00:02+01:00\n"
                    "Completed At: 2026-12-20T11:00:03+01:00\n"
                    "Command exited with code 2.\n\nCommand output:\nfailed"
                ),
            },
        ],
    )

    parsed = sessions.parse_agy("agy", str(log))
    lines = sessions.condense(parsed.events)
    assert any("[you #1] Run tests" in line for line in lines)
    assert any(
        "[error] run_command: Command exited with code 2." in line for line in lines
    )

    # Also verify condense tolerates events missing call_id/denial keys.
    legacy = [
        {"kind": "call", "name": "run_command", "input": {}},
        {"kind": "result", "error": True, "text": "boom"},
    ]
    assert sessions.condense(legacy) == ["[error] ?: boom", "[tools] run_command"]


def test_parse_agy_ignores_repo_source_skill_reads(tmp_path: Path) -> None:
    log = _write_agy_log(
        tmp_path,
        "conv-skills",
        [
            {
                "step_index": 0,
                "source": "USER_EXPLICIT",
                "type": "USER_INPUT",
                "created_at": "2026-12-20T12:00:00Z",
                "content": "<USER_REQUEST>\nReview skills\n</USER_REQUEST>",
            },
            {
                "step_index": 1,
                "source": "MODEL",
                "type": "PLANNER_RESPONSE",
                "created_at": "2026-12-20T12:00:01Z",
                "content": "Reading files.",
                "tool_calls": [
                    {
                        "name": "read_file",
                        "args": {
                            "Path": json.dumps(
                                "/home/nickolaj/dev/agents/skills/mine/SKILL.md"
                            )
                        },
                    },
                    {
                        "name": "read_file",
                        "args": {
                            "Path": json.dumps(
                                "/home/nickolaj/worktrees/agents/feat/skills/retro/SKILL.md"
                            )
                        },
                    },
                    {
                        "name": "read_file",
                        "args": {
                            "Path": json.dumps(
                                "/home/nickolaj/.gemini/config/skills/mine/SKILL.md"
                            )
                        },
                    },
                    {
                        "name": "read_file",
                        "args": {
                            "Path": json.dumps(
                                "/home/nickolaj/.gemini/antigravity-cli/builtin/skills/run-workflow/SKILL.md"
                            )
                        },
                    },
                    {
                        "name": "read_file",
                        "args": {
                            "Path": json.dumps(
                                "/home/nickolaj/dev/agents/.agents/skills/agent-plugin-dev/SKILL.md"
                            )
                        },
                    },
                ],
            },
        ],
    )

    parsed = sessions.parse_agy("agy", str(log))
    assert [e["name"] for e in parsed.events if e["kind"] == "skill"] == [
        "mine",
        "run-workflow",
        "agent-plugin-dev",
    ]


def test_parse_agy_strips_read_file_wrapper_for_version_matching(
    tmp_path: Path,
) -> None:
    raw_skill = (
        "---\n"
        "name: mine\n"
        "description: test\n"
        "---\n"
        "\n"
        "Answer the question with evidence.\n"
        "Count the runs.\n"
    )
    numbered = (
        "Created At: 2026-12-20T13:00:01+01:00\n"
        "Completed At: 2026-12-20T13:00:01+01:00\n"
        "Showing lines 1-7 of 7\n"
        "1: ---\n"
        "2: name: mine\n"
        "3: description: test\n"
        "4: ---\n"
        "5: \n"
        "6: Answer the question with evidence.\n"
        "7: Count the runs.\n"
    )
    log = _write_agy_log(
        tmp_path,
        "conv-ver",
        [
            {
                "step_index": 0,
                "source": "USER_EXPLICIT",
                "type": "USER_INPUT",
                "created_at": "2026-12-20T13:00:00Z",
                "content": "<USER_REQUEST>\nMine sessions\n</USER_REQUEST>",
            },
            {
                "step_index": 1,
                "source": "MODEL",
                "type": "PLANNER_RESPONSE",
                "created_at": "2026-12-20T13:00:01Z",
                "content": "",
                "tool_calls": [
                    {
                        "name": "read_file",
                        "args": {
                            "Path": json.dumps(
                                "/home/nickolaj/.gemini/config/skills/mine/SKILL.md"
                            )
                        },
                    }
                ],
            },
            {
                "step_index": 2,
                "source": "MODEL",
                "type": "GENERIC",
                "created_at": "2026-12-20T13:00:01Z",
                "content": numbered,
            },
        ],
    )

    parsed = sessions.parse_agy("agy", str(log))
    bodies = [e for e in parsed.events if e["kind"] == "body"]
    assert len(bodies) == 1
    assert bodies[0]["text"] == raw_skill

    matcher = sessions.Matcher(
        argparse.Namespace(skill=["mine"], tool=None, cmd=None, text=None)
    )
    runs = sessions.find_runs([parsed], matcher)
    assert len(runs) == 1
    versions = {"mine": [("abc1234 2026-12-20", sessions.body_text(raw_skill))]}
    assert sessions.version_of(runs[0], versions) == "abc1234 2026-12-20"


def test_parse_agy_reads_full_transcript_when_skill_body_truncated(
    tmp_path: Path,
) -> None:
    raw_skill = "---\nname: mine\n---\n\nFull body line one.\nFull body line two.\n"
    full_numbered = (
        "Showing lines 1-6 of 6\n"
        "1: ---\n"
        "2: name: mine\n"
        "3: ---\n"
        "4: \n"
        "5: Full body line one.\n"
        "6: Full body line two.\n"
    )
    log = _write_agy_log(
        tmp_path,
        "conv-trunc",
        [
            {
                "step_index": 0,
                "source": "USER_EXPLICIT",
                "type": "USER_INPUT",
                "created_at": "2026-12-20T13:00:00Z",
                "content": "<USER_REQUEST>\nMine\n</USER_REQUEST>",
            },
            {
                "step_index": 1,
                "source": "MODEL",
                "type": "PLANNER_RESPONSE",
                "created_at": "2026-12-20T13:00:01Z",
                "content": "",
                "tool_calls": [
                    {
                        "name": "read_file",
                        "args": {
                            "Path": json.dumps(
                                "/home/nickolaj/.gemini/config/skills/mine/SKILL.md"
                            )
                        },
                    }
                ],
            },
            {
                "step_index": 2,
                "source": "MODEL",
                "type": "GENERIC",
                "created_at": "2026-12-20T13:00:01Z",
                "content": "Showing lines 1-6 of 6\n1: ---\n<truncated 30 bytes>\n6: Full body line two.\n",
                "truncated_fields": ["content"],
            },
        ],
    )
    (log.parent / "transcript_full.jsonl").write_text(
        json.dumps(
            {
                "step_index": 2,
                "source": "MODEL",
                "type": "GENERIC",
                "content": full_numbered,
            }
        )
        + "\n"
    )

    parsed = sessions.parse_agy("agy", str(log))
    bodies = [e for e in parsed.events if e["kind"] == "body"]
    assert len(bodies) == 1
    assert bodies[0]["text"] == raw_skill


def test_version_of_indexes_per_skill() -> None:
    versions = {
        "mine": [("m111111 2026-12-01", "mine body instructions")],
        "retro": [("r222222 2026-12-02", "retro body instructions")],
    }
    mine_run = {
        "target": "skills:mine",
        "args": "",
        "body": {"text": "mine body instructions"},
    }
    wrong_skill_body = {
        "target": "mine",
        "args": "",
        "body": {"text": "retro body instructions"},
    }
    assert sessions.version_of(mine_run, versions) == "m111111 2026-12-01"
    assert sessions.version_of(wrong_skill_body, versions) == "unmatched"


def test_all_sessions_since_skips_old_files_by_mtime(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    old_log = _write_agy_log(
        tmp_path,
        "conv-old",
        [
            {
                "step_index": 0,
                "source": "USER_EXPLICIT",
                "type": "USER_INPUT",
                "created_at": "2026-12-01T10:00:00Z",
                "content": "<USER_REQUEST>\nOld prompt\n</USER_REQUEST>",
            }
        ],
    )
    new_log = _write_agy_log(
        tmp_path,
        "conv-new",
        [
            {
                "step_index": 0,
                "source": "USER_EXPLICIT",
                "type": "USER_INPUT",
                "created_at": "2026-12-20T10:00:00Z",
                "content": "<USER_REQUEST>\nNew prompt\n</USER_REQUEST>",
            }
        ],
    )
    old_ts = datetime(2026, 12, 1, 10, 0, tzinfo=timezone.utc).timestamp()
    new_ts = datetime(2026, 12, 20, 10, 0, tzinfo=timezone.utc).timestamp()
    os.utime(old_log, (old_ts, old_ts))
    os.utime(new_log, (new_ts, new_ts))

    monkeypatch.setattr(sessions, "CLAUDE_ROOTS", [])
    monkeypatch.setattr(sessions, "PI_ROOT", str(tmp_path / "no-pi"))
    monkeypatch.setattr(sessions, "AGY_ROOTS", [("agy", str(tmp_path))])

    parsed_paths: list[str] = []
    real_parse_agy = sessions.parse_agy

    def spy_parse_agy(source: str, path: str):
        parsed_paths.append(path)
        return real_parse_agy(source, path)

    monkeypatch.setattr(sessions, "parse_agy", spy_parse_agy)

    found = sessions.all_sessions(since="2026-12-10")
    assert [s.id for s in found] == ["conv-new"]
    assert parsed_paths == [str(new_log)]


def test_cmd_session_narrows_by_path_before_full_scan(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    _write_agy_log(
        tmp_path,
        "conv-other",
        [
            {
                "step_index": 0,
                "source": "USER_EXPLICIT",
                "type": "USER_INPUT",
                "created_at": "2026-12-19T10:00:00Z",
                "content": "<USER_REQUEST>\nOther session\n</USER_REQUEST>",
            }
        ],
    )
    target_log = _write_agy_log(
        tmp_path,
        "conv-target-99",
        [
            {
                "step_index": 0,
                "source": "USER_EXPLICIT",
                "type": "USER_INPUT",
                "created_at": "2026-12-20T10:00:00Z",
                "content": "<USER_REQUEST>\nTarget session\n</USER_REQUEST>",
            }
        ],
    )

    monkeypatch.setattr(sessions, "CLAUDE_ROOTS", [])
    monkeypatch.setattr(sessions, "PI_ROOT", str(tmp_path / "no-pi"))
    monkeypatch.setattr(sessions, "AGY_ROOTS", [("agy", str(tmp_path))])

    parsed_paths: list[str] = []
    real_parse_agy = sessions.parse_agy

    def spy_parse_agy(source: str, path: str):
        parsed_paths.append(path)
        return real_parse_agy(source, path)

    monkeypatch.setattr(sessions, "parse_agy", spy_parse_agy)

    sessions.cmd_session(argparse.Namespace(id="target-99", cwd=None))
    out = capsys.readouterr().out
    assert "session conv-target-99" in out
    assert "[you #1] Target session" in out
    assert parsed_paths == [str(target_log)]
