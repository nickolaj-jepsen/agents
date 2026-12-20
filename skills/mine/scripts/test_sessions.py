"""Unit tests for Antigravity transcript parsing in sessions.py."""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import sessions  # noqa: E402


def test_parse_agy_extracts_prompts_tools_and_skills(tmp_path: Path) -> None:
    log = tmp_path / "conv-123" / ".system_generated" / "logs" / "transcript.jsonl"
    log.parent.mkdir(parents=True)
    records = [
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
    ]
    log.write_text("\n".join(json.dumps(r) for r in records) + "\n")

    parsed = sessions.parse_agy("agy", str(log))
    assert parsed.id == "conv-123"
    assert parsed.cwd == "/home/nickolaj/dev/agents"
    assert [e["text"] for e in parsed.events if e["kind"] == "prompt"] == [
        "Fix the parser"
    ]
    assert [e["name"] for e in parsed.events if e["kind"] == "skill"] == ["mine"]
    calls = [e for e in parsed.events if e["kind"] == "call"]
    assert calls[0]["input"]["Path"] == "/home/nickolaj/dev/agents/README.md"
    assert (
        calls[2]["input"]["CommandLine"]
        == "pytest skills/mine/scripts/test_sessions.py"
    )
    assert any(e["kind"] == "result" and e["error"] for e in parsed.events)
