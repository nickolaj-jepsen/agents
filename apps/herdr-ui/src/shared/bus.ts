// Typed cross-mod shared state bus over Herdr's `shared()` / `setShared()`.
// Every channel shared between two mods is declared here once so shape drift is caught by `tsc`.
import { setShared, shared } from "herdr";

export interface WorkqueueShared {
  work: number;
  personal: number;
  rev: string;
}

export interface NotesShared {
  key: string | null;
  badge: number;
  newest: number | null;
  rev: string;
}

export interface NotesReaderShared {
  mode: "floating" | "docked";
  contents: { floating: boolean; docked: boolean };
  width: number | null;
}

export interface NotesShowShared {
  id: string;
  n: number;
}

export interface RecentRepo {
  machine: string | null;
  folder: string;
  at: number;
  open: boolean;
}

export interface SharedChannels {
  workqueue: WorkqueueShared;
  notes: NotesShared;
  "notes.reader": NotesReaderShared;
  "notes.show": NotesShowShared;
  "repos.recent": RecentRepo[];
  "sidebar.width": number;
  "workspace.panels": string[];
}

export type SharedKey = keyof SharedChannels;

/** Reads a typed cross-mod shared channel (returns `undefined` when unset). */
export function readShared<K extends SharedKey>(key: K): SharedChannels[K] | undefined {
  return shared(key) as SharedChannels[K] | undefined;
}

/** Publishes a typed cross-mod shared channel; every mod re-renders so it can react. */
export function writeShared<K extends SharedKey>(key: K, value: SharedChannels[K]): void {
  setShared(key, value);
}
