"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { playAsciiArtDraw } from "@/lib/ascii-playback";
import { ensureFigletLoaded, renderBannerArt } from "@/lib/figlet-art";
import { parseSSEStream } from "@/lib/sse-client";
import { VoiceInputController } from "@/lib/voice/VoiceInputController";
import { VoiceOutputController } from "@/lib/voice/VoiceOutputController";

type Phase = "idle" | "listening" | "sending" | "streaming" | "speaking";

const SILENCE_MS = 1500;
/** Batch tokens before re-FIGlet (aligns with slow SSE + line playback). */
const STREAM_DEBOUNCE_MS = 520;
const INTERIM_DEBOUNCE_MS = 300;

function pickFigletColumns(width: number): number {
  if (width < 480) return 52;
  if (width < 768) return 64;
  if (width < 1100) return 76;
  return 92;
}

export function TerminalFace() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [fontError, setFontError] = useState<string | null>(null);

  const columns = useSyncExternalStore(
    (onChange) => {
      if (typeof window === "undefined") return () => {};
      window.addEventListener("resize", onChange);
      return () => window.removeEventListener("resize", onChange);
    },
    () => pickFigletColumns(window.innerWidth),
    () => 88,
  );

  const micSupported = useSyncExternalStore(
    () => () => {},
    () =>
      typeof window !== "undefined" &&
      !!(window.SpeechRecognition ?? window.webkitSpeechRecognition),
    () => false,
  );

  const streamPreRef = useRef<HTMLPreElement>(null);
  const interimPreRef = useRef<HTMLPreElement>(null);
  const assistantBuffer = useRef("");
  const micRef = useRef<VoiceInputController | null>(null);
  const speakerRef = useRef<VoiceOutputController | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const streamDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const interimDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const streamGen = useRef(0);
  const interimGen = useRef(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    speakerRef.current = new VoiceOutputController({
      onEnd: () => {
        setPhase("idle");
      },
      onError: () => {
        setPhase("idle");
      },
    });
    return () => {
      speakerRef.current?.cancel();
    };
  }, []);

  useEffect(() => {
    ensureFigletLoaded().catch((e: unknown) => {
      setFontError(e instanceof Error ? e.message : "Could not load Banner font");
    });
  }, []);

  const flushStreamArt = useCallback(async () => {
    const gen = ++streamGen.current;
    const raw = assistantBuffer.current;
    const el = streamPreRef.current;
    try {
      const art = await renderBannerArt(raw, {
        columns,
        maxChars: 340,
      });
      if (gen !== streamGen.current) return;
      if (!el) return;
      await playAsciiArtDraw(el, art, () => gen === streamGen.current);
    } catch {
      if (gen !== streamGen.current) return;
      if (el && raw) {
        await playAsciiArtDraw(el, raw, () => gen === streamGen.current);
      }
    }
  }, [columns]);

  useEffect(() => {
    if (assistantBuffer.current.length > 0) {
      void flushStreamArt();
    }
  }, [columns, flushStreamArt]);

  const scheduleStreamArt = useCallback(() => {
    if (streamDebounceRef.current) {
      clearTimeout(streamDebounceRef.current);
    }
    streamDebounceRef.current = setTimeout(() => {
      streamDebounceRef.current = null;
      void flushStreamArt();
    }, STREAM_DEBOUNCE_MS);
  }, [flushStreamArt]);

  const flushInterimArt = useCallback(async () => {
    const gen = ++interimGen.current;
    const raw = interim.trim();
    const el = interimPreRef.current;
    if (!raw) {
      if (el) el.textContent = "";
      return;
    }
    try {
      const art = await renderBannerArt(raw, {
        columns: Math.max(40, columns - 4),
        maxChars: 140,
      });
      if (gen !== interimGen.current) return;
      if (!el) return;
      await playAsciiArtDraw(el, art, () => gen === interimGen.current);
    } catch {
      if (gen !== interimGen.current) return;
      if (el) {
        await playAsciiArtDraw(el, raw, () => gen === interimGen.current);
      }
    }
  }, [columns, interim]);

  useEffect(() => {
    if (phase !== "listening" || !interim.trim()) {
      interimGen.current += 1;
      if (interimPreRef.current) {
        interimPreRef.current.textContent = "";
      }
      return;
    }
    if (interimDebounceRef.current) {
      clearTimeout(interimDebounceRef.current);
    }
    interimDebounceRef.current = setTimeout(() => {
      interimDebounceRef.current = null;
      void flushInterimArt();
    }, INTERIM_DEBOUNCE_MS);
    return () => {
      if (interimDebounceRef.current) {
        clearTimeout(interimDebounceRef.current);
      }
    };
  }, [interim, phase, flushInterimArt]);

  const appendToken = useCallback(
    (raw: string) => {
      let text = raw;
      try {
        text = JSON.parse(raw) as string;
      } catch {
        /* raw token */
      }
      if (!text) return;
      assistantBuffer.current += text;
      scheduleStreamArt();
    },
    [scheduleStreamArt],
  );

  const runChat = useCallback(
    async (message: string) => {
      setError(null);
      assistantBuffer.current = "";
      streamGen.current += 1;
      if (streamPreRef.current) {
        streamPreRef.current.textContent = "";
      }

      const ac = new AbortController();
      fetchAbortRef.current = ac;

      setPhase("sending");
      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message }),
          signal: ac.signal,
        });

        if (ac.signal.aborted) return;

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        setPhase("streaming");
        let speakable = "";

        for await (const item of parseSSEStream(res.body)) {
          if (ac.signal.aborted) break;
          if (item.event === "token") {
            appendToken(item.data);
            try {
              const parsed = JSON.parse(item.data) as string;
              speakable += parsed;
            } catch {
              speakable += item.data;
            }
          } else if (item.event === "error") {
            let msg = item.data;
            try {
              const j = JSON.parse(item.data) as { message?: string };
              if (j.message) msg = j.message;
            } catch {
              /* keep raw */
            }
            setError(msg);
          } else if (item.event === "done") {
            break;
          }
        }

        if (ac.signal.aborted) return;

        if (streamDebounceRef.current) {
          clearTimeout(streamDebounceRef.current);
          streamDebounceRef.current = null;
        }
        await flushStreamArt();

        if (speakerRef.current?.isSupported() && speakable.trim()) {
          setPhase("speaking");
          speakerRef.current.enqueue(speakable);
        } else {
          setPhase("idle");
        }
      } catch (e) {
        if (e instanceof Error && e.name === "AbortError") {
          setPhase("idle");
          return;
        }
        setError(e instanceof Error ? e.message : "Request failed");
        setPhase("idle");
      } finally {
        fetchAbortRef.current = null;
      }
    },
    [appendToken, flushStreamArt],
  );

  const endConversation = useCallback(() => {
    fetchAbortRef.current?.abort();
    fetchAbortRef.current = null;
    micRef.current?.abort();
    micRef.current = null;
    speakerRef.current?.cancel();
    assistantBuffer.current = "";
    streamGen.current += 1;
    interimGen.current += 1;
    if (streamDebounceRef.current) {
      clearTimeout(streamDebounceRef.current);
      streamDebounceRef.current = null;
    }
    if (interimDebounceRef.current) {
      clearTimeout(interimDebounceRef.current);
      interimDebounceRef.current = null;
    }
    if (streamPreRef.current) {
      streamPreRef.current.textContent = "";
    }
    if (interimPreRef.current) {
      interimPreRef.current.textContent = "";
    }
    setInterim("");
    setError(null);
    setPhase("idle");
  }, []);

  const startListen = useCallback(() => {
    if (phase !== "idle") return;
    setError(null);
    setInterim("");
    speakerRef.current?.cancel();
    assistantBuffer.current = "";
    streamGen.current += 1;
    if (streamPreRef.current) {
      streamPreRef.current.textContent = "";
    }
    if (interimPreRef.current) {
      interimPreRef.current.textContent = "";
    }

    const mic = new VoiceInputController({
      silenceMs: SILENCE_MS,
      maxListenMs: 90_000,
      onInterim: (t) => setInterim(t),
      onFinal: (text) => {
        micRef.current = null;
        const trimmed = text.trim();
        setInterim("");
        interimGen.current += 1;
        if (interimPreRef.current) {
          interimPreRef.current.textContent = "";
        }
        if (!trimmed) {
          setPhase("idle");
          return;
        }
        void runChat(trimmed);
      },
      onError: (msg) => {
        micRef.current = null;
        setError(msg);
        setPhase("idle");
      },
    });

    if (!mic.isSupported()) {
      setError("Speech recognition needs a Chromium-based browser.");
      return;
    }

    micRef.current = mic;
    setPhase("listening");
    mic.start();
  }, [phase, runChat]);

  const listenDisabled = phase !== "idle";

  return (
    <div className="fixed inset-0 flex flex-col bg-black">
      <div className="ascii-stage relative z-10 flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden px-3 pb-28 pt-4 md:px-8 md:pb-32 md:pt-8">
        {phase === "listening" && interim.trim() ? (
          <div className="flex max-h-[38vh] min-h-0 w-full shrink-0 items-center justify-center overflow-hidden">
            <pre
              ref={interimPreRef}
              className="ascii-pre ascii-pre--interim phosphor-text phosphor-text--bold mx-auto flex max-h-full flex-col items-center text-[var(--accent)]"
              aria-hidden
            />
          </div>
        ) : null}

        <div className="flex min-h-0 w-full flex-1 items-center justify-center">
          <pre
            ref={streamPreRef}
            className="ascii-pre phosphor-text phosphor-text--bold mx-auto flex max-h-full min-h-0 w-full max-w-[100%] flex-col items-center text-[var(--foreground)] sm:max-w-[min(100%,118ch)]"
            aria-live="polite"
          />
        </div>

        {fontError ? (
          <p className="mt-4 font-mono text-sm text-red-400/90">{fontError}</p>
        ) : null}

        {error ? (
          <p className="mt-4 font-mono text-sm text-red-400/90">{error}</p>
        ) : null}

        {!micSupported ? (
          <p className="mt-4 font-mono text-sm text-[var(--dim)]">
            Speech recognition unavailable in this browser.
          </p>
        ) : null}
      </div>

      <div className="fixed bottom-0 left-0 right-0 z-20 flex justify-center gap-4 bg-black px-4 py-5 md:gap-8 md:py-6">
        <button
          type="button"
          onClick={startListen}
          disabled={listenDisabled}
          className="min-w-[10rem] rounded border border-[var(--accent)] bg-[var(--accent)]/15 px-6 py-3 font-mono text-sm font-semibold uppercase tracking-[0.2em] text-[var(--accent)] transition hover:bg-[var(--accent)]/25 disabled:cursor-not-allowed disabled:opacity-35"
        >
          Listen
        </button>
        <button
          type="button"
          onClick={endConversation}
          className="min-w-[10rem] rounded border border-white/25 bg-white/5 px-6 py-3 font-mono text-sm font-semibold uppercase tracking-[0.2em] text-white/80 transition hover:bg-white/10 hover:text-white"
        >
          End conversation
        </button>
      </div>
    </div>
  );
}
