// Web Speech API wrapper untuk Voice PT dengan cooldown minimum 3.5 detik.

export class VoicePT {
  constructor({ lang = 'ID', cooldownMs = 3500, muted = false } = {}) {
    this.lang = lang === 'EN' ? 'EN' : 'ID';
    this.cooldownMs = Math.max(3500, Number(cooldownMs) || 3500);
    this.muted = Boolean(muted);
    this.lastCueAt = 0;
  }

  isSupported() {
    return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted && this.isSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch (e) {}
    }
  }

  setLang(lang) {
    this.lang = lang === 'EN' ? 'EN' : 'ID';
  }

  _pickVoice() {
    if (!this.isSupported()) return { voice: null, langCode: this.lang === 'EN' ? 'en-US' : 'id-ID' };
    const voices = window.speechSynthesis.getVoices() || [];
    if (this.lang === 'EN') {
      const enVoice = voices.find((v) => /^en[-_]US/i.test(v.lang)) || voices.find((v) => /^en/i.test(v.lang));
      return { voice: enVoice || null, langCode: enVoice?.lang || 'en-US' };
    }
    const idVoice = voices.find((v) => /^id[-_]ID/i.test(v.lang)) || voices.find((v) => /^id/i.test(v.lang));
    if (idVoice) return { voice: idVoice, langCode: idVoice.lang };
    const fallbackEn = voices.find((v) => /^en[-_]US/i.test(v.lang)) || voices.find((v) => /^en/i.test(v.lang));
    return { voice: fallbackEn || null, langCode: 'id-ID' };
  }

  _speakRaw(text, rate = 1.05) {
    if (this.muted || !this.isSupported() || !text) return false;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(String(text));
      const { voice, langCode } = this._pickVoice();
      if (voice) utter.voice = voice;
      utter.lang = langCode;
      utter.rate = rate;
      utter.pitch = 1.0;
      window.speechSynthesis.speak(utter);
      return true;
    } catch (e) {
      return false;
    }
  }

  speakCue(text) {
    if (this.muted || !text) return false;
    const now = Date.now();
    if (now - this.lastCueAt < this.cooldownMs) return false;
    const spoken = this._speakRaw(text, 1.05);
    if (spoken) {
      this.lastCueAt = now;
    }
    return spoken;
  }

  speakCountdown(text) {
    if (this.muted || !text) return false;
    return this._speakRaw(text, 1.1);
  }

  destroy() {
    if (this.isSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch (e) {}
    }
  }
}
