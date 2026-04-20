const FONT = "Banner" as const;
const DEFAULT_FONT_PATH = "/fonts";

type FigletAPI = typeof import("figlet").default;

let figlet: FigletAPI | null = null;
let loadOnce: Promise<FigletAPI> | null = null;

function normalizeForFiglet(raw: string, maxChars: number): string {
  const collapsed = raw.replace(/\s+/g, " ").trim();
  const clipped =
    collapsed.length > maxChars ? collapsed.slice(-maxChars) : collapsed;
  return clipped.length > 0 ? clipped.toUpperCase() : "";
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export async function ensureFigletLoaded(): Promise<FigletAPI> {
  if (typeof window === "undefined") {
    throw new Error("Figlet is client-only");
  }
  if (figlet) return figlet;
  if (!loadOnce) {
    loadOnce = (async () => {
      const mod = await import("figlet");
      const f = mod.default;
      f.defaults({ fontPath: DEFAULT_FONT_PATH, fetchFontIfMissing: true });
      await f.loadFont(FONT);
      figlet = f;
      return f;
    })().catch((e) => {
      loadOnce = null;
      figlet = null;
      throw e;
    });
  }
  return loadOnce;
}

export type RenderBannerOptions = {
  /** Max characters from the end of the string (keeps recent stream visible). */
  maxChars: number;
  /** FIGlet output width in character columns (wrapping). */
  columns: number;
};

const defaultOpts: RenderBannerOptions = {
  maxChars: 320,
  columns: 88,
};

/**
 * Renders text as multi-line FIGlet Banner ASCII art (classic block style).
 */
export async function renderBannerArt(
  raw: string,
  opts: Partial<RenderBannerOptions> = {},
): Promise<string> {
  const { maxChars, columns } = { ...defaultOpts, ...opts };
  await ensureFigletLoaded();
  const normalized = normalizeForFiglet(raw, maxChars);
  if (!normalized) return "";

  const f = figlet!;
  const art = await f.text(normalized, {
    font: FONT,
    horizontalLayout: "fitted",
    width: columns,
    whitespaceBreak: true,
  });
  return art;
}

export function paintArtLinesInto(pre: HTMLElement, art: string): void {
  const lines = art.length > 0 ? art.split("\n") : [];
  pre.innerHTML = lines
    .map((line) => {
      const safe = escapeHtml(line);
      return `<span class="ascii-line block whitespace-pre">${safe}</span>`;
    })
    .join("");
}
