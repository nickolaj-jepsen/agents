/**
 * A plugin's gallery is radio buttons that CSS reads (Gallery.astro). What script adds is the
 * swipe: across the stage, it steps through the thumbnails of the strip that is shown.
 */

for (const root of document.querySelectorAll<HTMLElement>("[data-gallery]")) {
  const stage = root.querySelector<HTMLElement>(".g-stage");
  if (!stage) continue;
  let x0: number | null = null;
  stage.addEventListener("touchstart", (e) => (x0 = e.touches[0]?.clientX ?? null), {
    passive: true,
  });
  stage.addEventListener("touchend", (e) => {
    const x1 = e.changedTouches[0]?.clientX;
    if (x0 === null || x1 === undefined || Math.abs(x1 - x0) < 48) return;
    const strip = [...root.querySelectorAll<HTMLElement>(".g-thumbs")].find(
      (s) => s.offsetParent !== null,
    );
    const radios = [...(strip?.querySelectorAll<HTMLInputElement>("input") ?? [])];
    const at = radios.findIndex((r) => r.checked);
    const next = radios[(at + (x1 < x0 ? 1 : -1) + radios.length) % radios.length];
    if (next) next.checked = true;
    x0 = null;
  });
}

export {};
