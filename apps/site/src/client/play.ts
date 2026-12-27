/**
 * Plays a demo while at least half of it is on screen. It stops for good once the visitor has paused it or moved in it,
 * and never starts by itself for a visitor who asks for less motion.
 */
const calm = matchMedia("(prefers-reduced-motion: reduce)");
/** Pauses the observer made itself; any other pause or seek is the visitor's, and ends autoplay. */
const ours = new WeakSet<HTMLVideoElement>();
const touched = new WeakSet<HTMLVideoElement>();

const seen = new IntersectionObserver(
  (entries) => {
    for (const { target, isIntersecting } of entries) {
      const video = target as HTMLVideoElement;
      const auto = !calm.matches && !touched.has(video);
      if (isIntersecting) {
        if (auto) void video.play().catch(() => {});
      } else if (!video.paused && (auto || !video.checkVisibility())) {
        // Scrolled away, a demo playing by itself stops; switched away in a gallery, any does.
        ours.add(video);
        video.pause();
      }
    }
  },
  { threshold: 0.5 },
);

for (const video of document.querySelectorAll<HTMLVideoElement>("video[data-autoplay]")) {
  video.addEventListener("pause", () => {
    if (ours.has(video)) ours.delete(video);
    else touched.add(video);
  });
  video.addEventListener("seeking", () => touched.add(video));
  seen.observe(video);
}

export {};
