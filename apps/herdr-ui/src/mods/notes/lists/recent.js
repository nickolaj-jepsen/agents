// Recent: not built yet (`shown: false` in `tabs.js`). Its list is drawn by `draw`, and the keys
// it takes by `key`, as in `reports.js`.

/** The body of the tab while Recent is shown. */
export function draw(view, t) {
  return view.hint(t, "Not built yet.");
}

/** The keys, while the list has them; true when one was taken. */
export function key() {
  return false;
}
