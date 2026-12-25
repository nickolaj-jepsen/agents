/** Says `text` to a screen reader, through the page's one status line (Base.astro). */
export function say(text: string): void {
  const line = document.querySelector<HTMLElement>("[data-say]");
  if (!line) return;
  // The same words twice are no change, and would not be read again.
  line.textContent = line.textContent === text ? `${text}\u00a0` : text;
}
