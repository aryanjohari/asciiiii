export type VoiceInputHandlers = {
  onInterim?: (text: string) => void;
  onFinal?: (text: string) => void;
  onError?: (message: string) => void;
};

export type VoiceInputOptions = {
  /** Milliseconds of silence after speech before committing the question. */
  silenceMs: number;
  /** Hard cap on listening (ms); aborts with empty final if nothing captured. */
  maxListenMs: number;
  lang?: string;
} & VoiceInputHandlers;

type SpeechRecognitionCtor = new () => SpeechRecognition;

function getRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  return window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null;
}

/**
 * Wraps the Web Speech API (STT) with silence-based end-of-utterance detection.
 * Call {@link start} only when the UI is in a listening-safe state.
 */
export class VoiceInputController {
  private readonly silenceMs: number;
  private readonly maxListenMs: number;
  private readonly lang: string;
  private readonly onInterim?: (text: string) => void;
  private readonly onFinal?: (text: string) => void;
  private readonly onError?: (message: string) => void;

  private recognition: SpeechRecognition | null = null;
  private silenceTimer: ReturnType<typeof setInterval> | null = null;
  private maxTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSpeechAt = 0;
  private finalTranscript = "";
  private interimTranscript = "";
  private active = false;
  private committed = false;

  constructor(options: VoiceInputOptions) {
    this.silenceMs = options.silenceMs;
    this.maxListenMs = options.maxListenMs;
    this.lang = options.lang ?? "en-US";
    this.onInterim = options.onInterim;
    this.onFinal = options.onFinal;
    this.onError = options.onError;
  }

  isSupported(): boolean {
    return getRecognitionCtor() !== null;
  }

  start(): void {
    if (this.active) return;
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      this.onError?.("Speech recognition is not available in this browser.");
      return;
    }

    this.committed = false;
    this.active = true;
    this.finalTranscript = "";
    this.interimTranscript = "";
    this.lastSpeechAt = Date.now();

    const rec = new Ctor();
    this.recognition = rec;
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = this.lang;

    rec.onresult = (event: SpeechRecognitionEvent) => {
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const r = event.results[i];
        if (r.isFinal) {
          this.finalTranscript += r[0].transcript;
        } else {
          interim += r[0].transcript;
        }
      }
      this.interimTranscript = interim;
      this.lastSpeechAt = Date.now();
      const display = `${this.finalTranscript}${this.interimTranscript}`.trim();
      this.onInterim?.(display);
    };

    rec.onerror = (event: SpeechRecognitionErrorEvent) => {
      if (this.committed) return;
      if (event.error === "aborted") return;
      if (event.error === "no-speech") {
        return;
      }
      this.cleanupTimers();
      this.active = false;
      this.onError?.(event.message || event.error);
    };

    rec.onend = () => {
      if (!this.committed && this.active) {
        try {
          rec.start();
        } catch {
          /* ignore */
        }
      }
    };

    try {
      rec.start();
    } catch (e) {
      this.active = false;
      this.onError?.(e instanceof Error ? e.message : "Could not start microphone.");
      return;
    }

    this.silenceTimer = setInterval(() => {
      if (!this.active || this.committed) return;
      const combined = `${this.finalTranscript}${this.interimTranscript}`.trim();
      if (!combined) return;
      if (Date.now() - this.lastSpeechAt >= this.silenceMs) {
        this.commit(combined);
      }
    }, 110);

    this.maxTimer = setTimeout(() => {
      if (!this.active || this.committed) return;
      const combined = `${this.finalTranscript}${this.interimTranscript}`.trim();
      this.commit(combined);
    }, this.maxListenMs);
  }

  private commit(text: string): void {
    if (this.committed) return;
    this.committed = true;
    this.cleanupTimers();
    this.abort();
    this.active = false;
    this.onFinal?.(text);
  }

  /** Stop without firing onFinal. */
  abort(): void {
    this.committed = true;
    this.cleanupTimers();
    const rec = this.recognition;
    this.recognition = null;
    this.active = false;
    if (rec) {
      try {
        rec.abort();
      } catch {
        try {
          rec.stop();
        } catch {
          /* ignore */
        }
      }
    }
  }

  private cleanupTimers(): void {
    if (this.silenceTimer) {
      clearInterval(this.silenceTimer);
      this.silenceTimer = null;
    }
    if (this.maxTimer) {
      clearTimeout(this.maxTimer);
      this.maxTimer = null;
    }
  }
}
