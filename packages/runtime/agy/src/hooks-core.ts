import { isRecord } from "./mcp-core.ts";

/**
 * Pure types and builders for Antigravity lifecycle hooks (`hooks.json`).
 * Input and output use strict camelCase protojson.
 */

export type HookEventName =
  | "SessionStart"
  | "PreToolUse"
  | "PostToolUse"
  | "PreInvocation"
  | "PostInvocation"
  | "Stop";

export type HookToolCall = {
  id?: string;
  name?: string;
  args?: Record<string, unknown>;
};

export type HookInput = {
  conversationId?: string;
  workspacePaths?: string[];
  transcriptPath?: string;
  artifactDirectoryPath?: string;
  modelName?: string;
  lastUserInput?: string;
  hookEventName?: string;
  cwd?: string;
  toolCall?: HookToolCall;
  stepIdx?: number;
  error?: string;
  invocationNum?: number;
  initialNumSteps?: number;
  executionNum?: number;
  terminationReason?: string;
  fullyIdle?: boolean;
  continuationActive?: boolean;
};

export type PreToolUseInput = HookInput & { hookEventName: "PreToolUse"; toolCall: HookToolCall };
export type PostToolUseInput = HookInput & {
  hookEventName: "PostToolUse";
  toolCall: HookToolCall;
};
export type PreInvocationInput = HookInput & {
  hookEventName: "PreInvocation";
  invocationNum?: number;
};
export type StopInput = HookInput & { hookEventName: "Stop" };

export type InjectStep =
  | { systemMessage: { systemMessage: string; metadata?: Record<string, unknown> } }
  | { userMessage: string }
  | { errorMessage: { userMessage: string } };

export type InjectStepsOutput = {
  injectSteps?: InjectStep[];
  terminationBehavior?: "" | "force_continue" | "terminate";
};

/** Parses hook stdin JSON into a typed HookInput, or null when malformed. */
export function parseHookInput(raw: string): HookInput | null {
  if (!raw.trim()) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const toolCall = isRecord(parsed.toolCall)
    ? {
        ...(typeof parsed.toolCall.id === "string" ? { id: parsed.toolCall.id } : {}),
        ...(typeof parsed.toolCall.name === "string" ? { name: parsed.toolCall.name } : {}),
        ...(isRecord(parsed.toolCall.args) ? { args: parsed.toolCall.args } : {}),
      }
    : undefined;
  return {
    ...(typeof parsed.conversationId === "string" ? { conversationId: parsed.conversationId } : {}),
    ...(Array.isArray(parsed.workspacePaths)
      ? { workspacePaths: parsed.workspacePaths.filter((p): p is string => typeof p === "string") }
      : {}),
    ...(typeof parsed.transcriptPath === "string" ? { transcriptPath: parsed.transcriptPath } : {}),
    ...(typeof parsed.artifactDirectoryPath === "string"
      ? { artifactDirectoryPath: parsed.artifactDirectoryPath }
      : {}),
    ...(typeof parsed.modelName === "string" ? { modelName: parsed.modelName } : {}),
    ...(typeof parsed.lastUserInput === "string" ? { lastUserInput: parsed.lastUserInput } : {}),
    ...(typeof parsed.hookEventName === "string" ? { hookEventName: parsed.hookEventName } : {}),
    ...(typeof parsed.cwd === "string" ? { cwd: parsed.cwd } : {}),
    ...(toolCall ? { toolCall } : {}),
    ...(typeof parsed.stepIdx === "number" ? { stepIdx: parsed.stepIdx } : {}),
    ...(typeof parsed.error === "string" ? { error: parsed.error } : {}),
    ...(typeof parsed.invocationNum === "number" ? { invocationNum: parsed.invocationNum } : {}),
    ...(typeof parsed.initialNumSteps === "number"
      ? { initialNumSteps: parsed.initialNumSteps }
      : {}),
    ...(typeof parsed.executionNum === "number" ? { executionNum: parsed.executionNum } : {}),
    ...(typeof parsed.terminationReason === "string"
      ? { terminationReason: parsed.terminationReason }
      : {}),
    ...(typeof parsed.fullyIdle === "boolean" ? { fullyIdle: parsed.fullyIdle } : {}),
    ...(typeof parsed.continuationActive === "boolean"
      ? { continuationActive: parsed.continuationActive }
      : {}),
  };
}

/**
 * Completes a hook's output for its event. agy before 1.5.30 denies the tool call when a
 * `PreToolUse` hook leaves `decision` out; "allow" is what later versions default to.
 */
export function hookOutput(
  event: string | undefined,
  output: Record<string, unknown> = {},
): Record<string, unknown> {
  return event === "PreToolUse" ? { decision: "allow", ...output } : output;
}

/** Builds a `systemMessage` step for `injectSteps`; `userMarkdown` shows inline to the user only. */
export function systemMessageStep(text: string, userMarkdown?: string): InjectStep {
  return userMarkdown !== undefined
    ? { systemMessage: { systemMessage: text, metadata: { user_markdown: userMarkdown } } }
    : { systemMessage: { systemMessage: text } };
}

/** Resolves the agent's cwd from hook input, falling back to the first workspace path or `fallback`. */
export function hookCwd(input: HookInput, fallback = ""): string {
  return input.cwd || input.workspacePaths?.[0] || fallback;
}
