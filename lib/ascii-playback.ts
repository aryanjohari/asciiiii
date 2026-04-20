import gsap from "gsap";

/**
 * FIGlet fonts (e.g. Banner) stack many horizontal scanlines per glyph.
 * Rows must stay visible together — clearing each row showed only a slice of a letter.
 */
export const DRAW_TIMINGS = {
  /** Per-row reveal (seconds). */
  duration: 0.32,
  /** Delay between each horizontal row (top → bottom). */
  stagger: 0.045,
} as const;

/**
 * Renders full multi-line ASCII art, then “draws” it by revealing each horizontal
 * row in order (stagger). Earlier rows stay visible so Banner letters complete.
 */
export async function playAsciiArtDraw(
  el: HTMLPreElement | null,
  art: string,
  isValid: () => boolean,
  timings: typeof DRAW_TIMINGS = DRAW_TIMINGS,
): Promise<void> {
  if (!el) return;
  gsap.killTweensOf(el.querySelectorAll(".ascii-line"));

  if (!isValid()) return;

  const rows = art.split("\n");
  el.innerHTML = "";

  const spans: HTMLSpanElement[] = [];
  for (const row of rows) {
    const span = document.createElement("span");
    span.className =
      "ascii-line ascii-line--stage block w-max max-w-[100vw] whitespace-pre";
    span.textContent = row.length === 0 ? "\u00a0" : row;
    el.appendChild(span);
    spans.push(span);
  }

  if (spans.length === 0) return;
  if (!isValid()) return;

  await new Promise<void>((resolve) => {
    gsap.fromTo(
      spans,
      { opacity: 0, y: 6, filter: "blur(5px)" },
      {
        opacity: 1,
        y: 0,
        filter: "blur(0px)",
        duration: timings.duration,
        stagger: timings.stagger,
        ease: "sine.out",
        onComplete: () => resolve(),
      },
    );
  });

  if (!isValid()) {
    gsap.killTweensOf(spans);
  }
}
