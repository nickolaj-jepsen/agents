import type { Child } from "@agents/herdr/children.ts";
import type { Color } from "gpui-kit";
import type { AgentInfo, FolderWatch, PaneInfo, SpaceInfo } from "herdr";
import type { Landing } from "./landing.ts";
import type { GivenSpaceName } from "./repo-names.ts";

export interface GitLines {
  added: number;
  removed: number;
}

export interface GitFacts {
  top: string;
  name: string;
  lines: GitLines | null;
  dirty: boolean | null;
  branch: string;
  ahead: number;
  behind: number;
  repo: string;
  linked: boolean;
}

export interface PrInfo {
  number: number;
  state: string;
  draft: boolean;
  title: string;
  url: string;
  failing: boolean;
}

export interface MachineInfo {
  name: string;
  state?: string;
  why?: string;
  via?: boolean;
  target?: string;
  host?: string;
  session?: string;
  temporary?: boolean;
  keeps_running_after_logout?: boolean;
}

export interface ReconnectState {
  machine: MachineInfo;
  removed: boolean;
  busy?: boolean;
  error?: string | null;
}

export interface StatusSince {
  s: string;
  at: number;
}

export interface SidebarTerminal {
  address: string;
  state?: string;
  status?: string;
  parent?: string | null;
  app?: string | null;
  agent?: string | null;
  title?: string;
  space?: string;
  tab?: string;
  pane?: string | null;
  created_ms?: number | null;
  since?: number | null;
  program?: {
    name?: string;
    icon?: string | null;
    tint?: boolean;
    shell?: boolean;
    agent?: boolean;
  } | null;
  labels?: Record<string, string | undefined> | null;
  report?: {
    app?: string | null;
    kind?: string | null;
    msg?: string | null;
    message?: string | null;
  } | null;
}

export type SidebarAgent = AgentInfo & {
  labels?: Record<string, string | undefined> | null;
  report?: {
    app?: string | null;
    kind?: string | null;
    msg?: string | null;
    message?: string | null;
  } | null;
  agent?: string | null;
};

export interface AgentNode {
  a: SidebarAgent;
  depth: number;
  helpers: SidebarTerminal[];
  kids: AgentNode[];
  children?: Child[];
  more?: number;
  settled?: boolean;
}

export interface ShellRow extends PaneInfo {
  space: string;
  tabName: string;
  opened: number | null;
}

export interface CheckoutModel {
  key: string;
  top: string;
  git: GitFacts | null;
  space: string;
  spaces: string[];
  rows: AgentNode[];
  shells: ShellRow[];
  settled: AgentInfo[];
}

export interface RepoModel {
  id: string;
  name: string;
  machine: string | null;
  target: string;
  checkouts: CheckoutModel[];
  counts: Record<string, number>;
  agents: number;
  shells: number;
  folded: boolean;
}

export interface PlaceRef {
  repo: RepoModel;
  checkout: CheckoutModel;
}

export interface NeedEntry {
  a: SidebarAgent;
  s: string;
  at: number;
  place: PlaceRef | undefined;
}

export interface SidebarModel {
  hosts: Map<string | null, RepoModel[]>;
  repos: RepoModel[];
  ids: string[];
  needs: NeedEntry[];
  waiting: boolean;
}

export interface VisibleCheckout {
  key: string;
  on: string | null;
  top: string;
  branch: string;
}

export interface DragState {
  kind: "repo" | "checkout";
  scope: string;
  id: string;
  over: string | null;
}

export interface RowDragState {
  id: string;
  from: number;
  ids: string[];
  y: number;
  start: number;
  sizes: number[];
  over: number | null;
}

export type HueFn = (name: string | null) => Color;

export interface SidebarState {
  git: Record<string, GitFacts | null>;
  landings: Record<string, Landing | null>;
  landQueue: Set<string>;
  checked: Record<string, number>;
  unsure: Set<string>;
  pending: Set<string>;
  busy: Record<string, boolean>;
  ready: Record<string, boolean>;
  at: Record<string, string>;
  watching: Map<string, FolderWatch | null>;
  seen: Record<string, number>;
  given: Record<string, GivenSpaceName>;
  renaming: Record<string, { name: string; at: number }>;
  machines: MachineInfo[];
  machineColors: Record<string, string>;
  reconnecting: Record<string, ReconnectState>;
  foldedRepos: Set<string>;
  openedRepos: Set<string>;
  failedAt: Record<string, number>;
  expired: Set<string>;
  since: Record<string, StatusSince>;
  prs: Record<string, PrInfo | null>;
  prChecked: Record<string, number>;
  prQueue: VisibleCheckout[];
  visible: VisibleCheckout[];
  open: Set<string>;
  repoOrder: string[];
  checkoutOrder: Record<string, string[]>;
  agentOrder: string[];
  cardSizes: Record<string, number>;
  rowSizes: Record<string, number>;
  needs: NeedEntry[];
  leftBehind: Record<string, number>;
  leftAt: number;
  tick: number;
  openKey: string;
  copiedLogin: string | null;
  waiting: boolean;
  refreshing: boolean;
  landBusy: boolean;
  prBusy: boolean;
  leftBusy: boolean;
  revealed: string | null | undefined;
  revealedAt: number;
  opened: string | null;
}

export type SidebarSpace = SpaceInfo;
