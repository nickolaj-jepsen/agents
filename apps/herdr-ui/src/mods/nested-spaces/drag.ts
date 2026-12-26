// Drag-and-drop state machine for the sidebar:
// - Repo tabs among open or folded repos
// - Checkout bars within their repo card
// - Pointer-based agent row dragging with SLOP threshold and live reordering
import {
  div,
  type Context,
  type Element,
  type MouseButtonEvent,
  type MouseMoveEvent,
} from "gpui-kit";
import { dropIndex, SLOP } from "../../shared/drop.ts";
import { writeStorage, type StorageLike } from "../../shared/storage.ts";
import type { Theme } from "../../shared/ui.ts";
import { landed, reorderIds } from "./sidebar-logic.ts";
import type { AgentNode, DragState, RowDragState, SidebarState } from "./types.ts";

export { reorderIds };

export class DragController {
  drag: DragState | null = null;
  rowDrag: RowDragState | null = null;
  droppedAt = 0;
  private readonly state: SidebarState;
  private readonly storage: StorageLike;

  constructor(state: SidebarState, storage: StorageLike) {
    this.state = state;
    this.storage = storage;
  }

  /** Attaches drag-start to a repo tab or checkout bar handle. */
  dragSource(el: Element, kind: "repo" | "checkout", scope: string, id: string): Element {
    return el.on_mouse_down("left", () => {
      this.drag = { kind, scope, id, over: null };
    });
  }

  /** Attaches drag-hover and drop handling to a repo box or checkout card. */
  dropTarget(
    el: Element,
    kind: "repo" | "checkout",
    scope: string,
    id: string,
    ids: readonly string[],
  ): Element {
    const d = this.drag?.kind === kind && this.drag.scope === scope ? this.drag : null;
    return el
      .when(Boolean(d) && d?.id === id && Boolean(d?.over) && d?.over !== id, (e) => e.opacity(0.5))
      .on_mouse_move((_e, cx) => {
        const cur = this.drag;
        if (cur?.kind !== kind || cur.scope !== scope || cur.over === id) return;
        if (!cur.over && id === cur.id) return; // still on itself: a click so far
        cur.over = id;
        cx.notify();
      })
      .on_mouse_up("left", (_e, cx) => {
        const cur = this.drag;
        // An open repo let go over the folded ones, or the reverse, lands where the line is.
        if (cur?.kind !== kind || (cur.scope !== scope && kind !== "repo")) return;
        this.drag = null;
        if (cur.over && cur.over !== cur.id) this.reorder(kind, cur.scope, ids, cur.id, cur.over);
        cx.notify();
      });
  }

  /** Inserts the accent drop-line into a list of elements while dragging. */
  marked(
    kind: "repo" | "checkout",
    scope: string | undefined,
    ids: readonly string[],
    els: readonly Element[],
    t: Theme,
  ): Element[] {
    const d = this.drag?.kind === kind && this.drag.scope === scope ? this.drag : null;
    if (!d?.over || d.over === d.id) return [...els];
    const from = ids.indexOf(d.id);
    const at = ids.indexOf(d.over);
    if (from < 0 || at < 0) return [...els];
    const out = [...els];
    out.splice(from < at ? at + 1 : at, 0, div().h(2).mx(2).flex_none().rounded(1).bg(t.accent!));
    return out;
  }

  reorder(
    kind: "repo" | "checkout",
    scope: string,
    ids: readonly string[],
    from: string,
    to: string,
  ): void {
    const next = reorderIds(ids, from, to);
    if (kind === "repo") {
      const shown = new Set(next);
      this.state.repoOrder = [...next, ...this.state.repoOrder.filter((k) => !shown.has(k))];
      writeStorage(this.storage, "order.repos", this.state.repoOrder);
    } else {
      this.state.checkoutOrder[scope] = next;
      writeStorage(this.storage, "order.checkouts", this.state.checkoutOrder);
    }
  }

  /** Starts a potential agent-row drag on pointer down; stays a click until pointer moves SLOP. */
  grabRow(e: MouseButtonEvent, cx: Context, rows: readonly AgentNode[], id: string): void {
    cx.stop_propagation();
    const localY =
      (e as MouseButtonEvent & { local_position?: { y?: number } }).local_position?.y ?? 0;
    this.rowDrag = {
      id,
      from: rows.findIndex((n) => n.a.address === id),
      ids: rows.map((n) => n.a.address),
      y: e.position.y,
      start: e.position.y - localY,
      sizes: rows.map((n) => this.state.rowSizes[n.a.address] ?? 0),
      over: null,
    };
  }

  /** Tracks window pointer movement during an agent-row drag. */
  rowMove(e: MouseMoveEvent, cx: Context): void {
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

  /** Completes an agent-row drag on pointer release. */
  rowDrop(cx: Context): void {
    const d = this.rowDrag;
    if (!d) return;
    this.rowDrag = null;
    if (d.over === null) return; // never became a drag: the row's own click
    this.droppedAt = Date.now();
    if (d.over !== d.from) {
      this.state.agentOrder = landed(this.state.agentOrder, d.ids, d.from, d.over);
      writeStorage(this.storage, "order.agents", this.state.agentOrder);
    }
    cx.notify();
  }
}
