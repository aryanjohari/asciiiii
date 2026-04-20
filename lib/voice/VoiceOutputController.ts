export type VoiceOutputHandlers = {
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
};

/**
 * Simple queue over {@link speechSynthesis} for assistant TTS.
 */
export class VoiceOutputController {
  private queue: string[] = [];
  private speaking = false;
  private cancelled = false;
  private readonly onStart?: () => void;
  private readonly onEnd?: () => void;
  private readonly onError?: (message: string) => void;
  private readonly lang: string;
  private readonly rate: number;
  private readonly pitch: number;

  constructor(
    options: VoiceOutputHandlers & {
      lang?: string;
      rate?: number;
      pitch?: number;
    } = {},
  ) {
    this.onStart = options.onStart;
    this.onEnd = options.onEnd;
    this.onError = options.onError;
    this.lang = options.lang ?? "en-US";
    this.rate = options.rate ?? 1;
    this.pitch = options.pitch ?? 1;
  }

  isSupported(): boolean {
    return typeof window !== "undefined" && "speechSynthesis" in window;
  }

  enqueue(text: string): void {
    this.cancelled = false;
    const t = text.trim();
    if (!t) {
      this.flushEndIfIdle();
      return;
    }
    this.queue.push(t);
    this.pump();
  }

  cancel(): void {
    this.cancelled = true;
    this.queue = [];
    this.speaking = false;
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  }

  private flushEndIfIdle(): void {
    if (!this.speaking && this.queue.length === 0) {
      this.onEnd?.();
    }
  }

  private pump(): void {
    if (typeof window === "undefined") return;
    if (this.speaking || this.queue.length === 0) return;

    const next = this.queue.shift();
    if (!next) {
      this.flushEndIfIdle();
      return;
    }

    const synth = window.speechSynthesis;
    this.speaking = true;
    this.onStart?.();

    const utter = new SpeechSynthesisUtterance(next);
    utter.lang = this.lang;
    utter.rate = this.rate;
    utter.pitch = this.pitch;

    utter.onend = () => {
      if (this.cancelled) return;
      this.speaking = false;
      if (this.queue.length === 0) {
        this.onEnd?.();
      } else {
        this.pump();
      }
    };

    utter.onerror = (e) => {
      if (this.cancelled) return;
      this.speaking = false;
      this.onError?.(e.error || "speech-synthesis-error");
      this.queue = [];
      this.onEnd?.();
    };

    try {
      synth.speak(utter);
    } catch (e) {
      this.speaking = false;
      this.onError?.(e instanceof Error ? e.message : "speak failed");
      this.onEnd?.();
    }
  }
}
