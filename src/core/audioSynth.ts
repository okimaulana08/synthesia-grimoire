import type { BiomeId, ElementId, Rarity } from '../types';

export class AudioSynth {
  private ctx: AudioContext | null = null;
  public enabled = true;
  public bgmEnabled = true;

  // Adaptive BGM Sequencer State
  private bgmTimer: number | null = null;
  private bgmStep = 0;
  private bgmBiome: BiomeId = 'ossuary';
  private bgmIsBoss = false;
  private bgmPhase2 = false;

  private ensureContext(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
    this.startBgmLoop();
  }

  public toggle(): boolean {
    this.enabled = !this.enabled;
    if (!this.enabled) {
      this.stopBgmLoop();
    } else {
      this.ensureContext();
      this.startBgmLoop();
    }
    return this.enabled;
  }

  public setMusicContext(biome: BiomeId, isBoss: boolean, phase2 = false): void {
    const changed = this.bgmBiome !== biome || this.bgmIsBoss !== isBoss || this.bgmPhase2 !== phase2;
    this.bgmBiome = biome;
    this.bgmIsBoss = isBoss;
    this.bgmPhase2 = phase2;
    if (changed && this.enabled && this.bgmEnabled) {
      this.startBgmLoop();
    }
  }

  private stopBgmLoop(): void {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }

  private startBgmLoop(): void {
    this.stopBgmLoop();
    if (!this.enabled || !this.bgmEnabled) return;
    const tempoMs = this.bgmIsBoss
      ? this.bgmPhase2
        ? 185
        : 220
      : this.bgmBiome === 'clockwork'
        ? 250
        : this.bgmBiome === 'abyss'
          ? 270
          : 310;

    this.bgmTimer = window.setInterval(() => {
      if (!this.enabled || !this.bgmEnabled || !this.ctx || this.ctx.state !== 'running') return;
      this.playBgmBeat();
      this.bgmStep = (this.bgmStep + 1) % 16;
    }, tempoMs);
  }

  private playBgmBeat(): void {
    const scales: Record<BiomeId, number[]> = {
      ossuary: [146.83, 174.61, 220.0, 261.63, 293.66, 329.63, 349.23, 440.0], // D minor gothic
      fungal: [185.0, 220.0, 277.18, 329.63, 369.99, 440.0, 493.88, 554.37], // F# minor dreamy
      citadel: [164.81, 196.0, 246.94, 293.66, 329.63, 392.0, 440.0, 493.88], // E minor astral
      clockwork: [130.81, 155.56, 196.0, 233.08, 261.63, 311.13, 392.0, 466.16], // C minor rhythmic
      abyss: [123.47, 146.83, 185.0, 220.0, 246.94, 293.66, 349.23, 369.99], // B minor void
    };
    const sc = scales[this.bgmBiome];
    const step = this.bgmStep;

    if (this.bgmIsBoss) {
      // Driving heroic boss bassline + aggressive melodic lead
      const bassIdx = [0, 0, 2, 0, 3, 2, 1, 0, 0, 0, 4, 3, 2, 1, 2, 0][step];
      this.tone(sc[bassIdx] * 0.5, sc[bassIdx] * 0.49, 0.17, 'sawtooth', 0.036);
      if (step % 2 === 0 || this.bgmPhase2) {
        const leadIdx = [4, 5, 7, 5, 6, 4, 5, 3, 4, 6, 7, 6, 5, 4, 3, 2][step];
        this.tone(sc[leadIdx], sc[leadIdx] * 1.005, 0.19, this.bgmPhase2 ? 'triangle' : 'sine', 0.032);
      }
      if (step % 4 === 0) {
        this.noise(0.05, 0.035, 1800);
      }
    } else {
      // Atmospheric storybook biome arpeggio
      const arp = [0, 2, 4, 6, 5, 4, 2, 3, 0, 2, 5, 7, 6, 4, 3, 1][step];
      if (step % 4 === 0) {
        this.tone(sc[0] * 0.5, sc[0] * 0.5, 0.55, 'sine', 0.03);
      }
      if (this.bgmBiome === 'clockwork' && step % 2 === 0) {
        // Subtle brass clockwork tick
        this.tone(1100, 760, 0.03, 'triangle', 0.018);
      }
      this.tone(sc[arp], sc[arp], 0.32, this.bgmBiome === 'fungal' ? 'sine' : 'triangle', 0.024);
    }
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    gainVal = 0.14,
    delay = 0,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(30, freqStart), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private noise(duration: number, gainVal = 0.12, highpass = 800): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const sampleRate = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, Math.floor(sampleRate * duration), sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = highpass;

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  public playSlash(): void {
    this.noise(0.09, 0.12, 1600);
    this.tone(540, 210, 0.1, 'triangle', 0.11);
  }

  public playParry(): void {
    // Crisp metallic Hollow Knight / Sekiro parry clang!
    this.tone(980, 1760, 0.16, 'triangle', 0.18);
    this.tone(1480, 2400, 0.18, 'sine', 0.14, 0.02);
    this.noise(0.08, 0.14, 2400);
  }

  public playPerfectParry(): void {
    // Thunderous Sekiro / Nine Sols Boss Perfect Parry Bell + Counter Ring!
    this.tone(160, 62, 0.24, 'sawtooth', 0.2);
    this.tone(1046.5, 2093, 0.28, 'triangle', 0.22);
    this.tone(1567.98, 2637, 0.34, 'sine', 0.18, 0.02);
    this.tone(2093, 3136, 0.32, 'sine', 0.13, 0.055);
    this.noise(0.14, 0.18, 2800);
  }

  public playParryTelegraph(): void {
    // Sharp metallic glint chime warning player to press Slash (Z) for Perfect Parry!
    this.tone(1320, 1980, 0.12, 'sine', 0.13);
    this.tone(1760, 2640, 0.1, 'triangle', 0.09, 0.03);
  }

  public playReaction(kind: 'vaporize' | 'electro' | 'swirl' | 'shatter' | 'eclipse'): void {
    if (kind === 'vaporize') {
      this.noise(0.22, 0.13, 1800);
      this.tone(320, 740, 0.2, 'triangle', 0.13);
    } else if (kind === 'electro') {
      this.tone(1180, 420, 0.16, 'square', 0.12);
      this.tone(1640, 880, 0.14, 'sine', 0.1, 0.04);
    } else if (kind === 'swirl') {
      this.noise(0.2, 0.1, 1200);
      this.tone(480, 960, 0.22, 'sine', 0.12);
    } else if (kind === 'shatter') {
      this.noise(0.16, 0.16, 2600);
      this.tone(860, 220, 0.18, 'sawtooth', 0.16);
      this.tone(1560, 2200, 0.14, 'triangle', 0.12, 0.02);
    } else {
      this.tone(260, 520, 0.24, 'triangle', 0.14);
      this.tone(780, 1170, 0.22, 'sine', 0.11, 0.05);
    }
  }

  public playLootPickup(): void {
    this.tone(740, 1180, 0.09, 'sine', 0.085);
  }

  public playChestOpen(): void {
    [440, 554.37, 659.25, 880, 1108.73].forEach((n, i) => this.tone(n, n * 1.02, 0.22, 'triangle', 0.13, i * 0.055));
  }

  public playPortal(): void {
    this.tone(320, 740, 0.22, 'sine', 0.11);
    this.tone(480, 960, 0.2, 'triangle', 0.08, 0.05);
  }

  public playStageClear(): void {
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((n, i) =>
      this.tone(n, n * 1.01, 0.34, 'triangle', 0.14, i * 0.08),
    );
  }

  public playHit(isCrit = false): void {
    this.tone(isCrit ? 190 : 140, 55, 0.09, 'sawtooth', isCrit ? 0.18 : 0.12);
    if (isCrit) {
      this.tone(880, 1320, 0.11, 'sine', 0.11, 0.02);
    }
  }

  public playPogo(): void {
    this.tone(420, 980, 0.14, 'triangle', 0.15);
    this.tone(840, 1480, 0.12, 'sine', 0.1, 0.02);
  }

  public playJump(isDouble = false): void {
    this.tone(isDouble ? 340 : 240, isDouble ? 680 : 480, 0.11, 'sine', 0.1);
  }

  public playDash(): void {
    this.noise(0.14, 0.1, 900);
    this.tone(620, 180, 0.14, 'sine', 0.1);
  }

  public playChantTier(tier: 1 | 2 | 3 | 4): void {
    if (tier === 1) {
      this.tone(440, 520, 0.08, 'sine', 0.06);
    } else if (tier === 2) {
      this.tone(523.25, 659.25, 0.14, 'triangle', 0.11);
      this.tone(783.99, 783.99, 0.12, 'sine', 0.07, 0.03);
    } else if (tier === 3) {
      this.tone(659.25, 880, 0.18, 'triangle', 0.13);
      this.tone(987.77, 1318.5, 0.2, 'sine', 0.09, 0.035);
    } else {
      // Grand Celestial Astrolabe Bell Chime (Tier IV Ready!)
      [523.25, 783.99, 1046.5, 1567.98].forEach((n, i) =>
        this.tone(n, n * 1.015, 0.34, i % 2 === 0 ? 'triangle' : 'sine', 0.13, i * 0.04),
      );
      this.noise(0.14, 0.07, 2600);
    }
  }

  public playSpell(el: ElementId, tier: 1 | 2 | 3 | 4 = 1): void {
    const map: Record<ElementId, [number, number, OscillatorType]> = {
      pyro: [260, 120, 'sawtooth'],
      hydro: [440, 620, 'sine'],
      electro: [960, 320, 'square'],
      aero: [580, 940, 'triangle'],
      geo: [135, 65, 'sawtooth'],
      umbra: [310, 155, 'triangle'],
    };
    const [a, b, type] = map[el];
    const vol = 0.11 + tier * 0.022;
    const dur = 0.18 + tier * 0.06;
    this.tone(a, b, dur, type, vol);
    this.tone(a * 1.5, b * 1.5, dur * 0.8, 'sine', 0.06 + tier * 0.015, 0.025);
    if (tier >= 3) {
      this.tone(a * 0.5, b * 0.45, dur * 1.15, 'sawtooth', 0.11, 0.01);
      this.noise(0.18, 0.09, el === 'geo' || el === 'pyro' ? 600 : 1400);
    }
    if (tier === 4) {
      // Cataclysmic low-end drop + celestial overtone!
      this.tone(110, 42, 0.52, 'sawtooth', 0.22, 0);
      this.tone(a * 2, b * 2.2, 0.38, 'triangle', 0.12, 0.05);
      this.noise(0.32, 0.14, 900);
    }
  }

  public playFusion(): void {
    this.tone(110, 48, 0.45, 'sawtooth', 0.2);
    this.tone(523.25, 1046.5, 0.35, 'triangle', 0.14, 0.04);
    this.tone(659.25, 1318.5, 0.38, 'sine', 0.12, 0.09);
    this.tone(783.99, 1567.98, 0.42, 'sine', 0.11, 0.14);
    this.noise(0.25, 0.12, 1200);
  }

  public playHeal(): void {
    this.tone(440, 660, 0.2, 'sine', 0.12, 0);
    this.tone(554.37, 830.6, 0.22, 'sine', 0.12, 0.08);
    this.tone(659.25, 987.77, 0.28, 'triangle', 0.12, 0.16);
  }

  public playStaggerBreak(): void {
    this.tone(180, 50, 0.4, 'sawtooth', 0.22);
    this.tone(1200, 420, 0.28, 'triangle', 0.16, 0.03);
    this.noise(0.2, 0.16, 2000);
  }

  public playHurt(): void {
    this.tone(180, 75, 0.16, 'sawtooth', 0.16);
  }

  public playLevelUp(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => this.tone(n, n * 1.02, 0.24, 'triangle', 0.13, i * 0.07));
  }

  public playGacha(rarity: Rarity): void {
    const base =
      rarity === 'UR'
        ? [523, 659, 784, 1046, 1318, 1568]
        : rarity === 'SSR'
          ? [440, 554, 659, 880, 1108]
          : rarity === 'SR'
            ? [392, 494, 587, 784]
            : [330, 440];
    base.forEach((n, idx) => this.tone(n, n * 1.03, 0.28, 'triangle', 0.13, idx * 0.065));
  }
}
