/**
 * Copilot voice via the Web Speech API. Optional: if unavailable, or no voice for the
 * language exists, the game silently continues with subtitles only.
 */
export class SpeechService {
  private voices: SpeechSynthesisVoice[] = [];
  enabled = true;
  /** Copilot voice volume 0..1 (speech synthesis does not go through Web Audio). */
  volume = 1;

  constructor() {
    if (!this.supported) return;
    const load = () => (this.voices = window.speechSynthesis.getVoices());
    load();
    window.speechSynthesis.addEventListener?.('voiceschanged', load);
  }

  get supported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  }

  hasVoiceFor(lang: string): boolean {
    const prefix = lang.slice(0, 2).toLowerCase();
    return this.voices.some((v) => v.lang.toLowerCase().startsWith(prefix));
  }

  /** iOS only allows speech after a user gesture; speak an empty utterance once to unlock. */
  unlock(): void {
    if (!this.supported) return;
    try {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      window.speechSynthesis.speak(u);
    } catch {
      /* ignore */
    }
  }

  speak(text: string, lang: string, interrupt: boolean): void {
    if (!this.enabled || !this.supported) return;
    try {
      const synth = window.speechSynthesis;
      if (interrupt) synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang;
      const prefix = lang.slice(0, 2).toLowerCase();
      const voice =
        this.voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ??
        this.voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
      if (voice) u.voice = voice;
      u.rate = 1.05;
      u.volume = Math.max(0, Math.min(1, this.volume));
      u.pitch = 1;
      synth.speak(u);
    } catch {
      /* speech is optional */
    }
  }

  cancel(): void {
    if (this.supported) window.speechSynthesis.cancel();
  }
}
