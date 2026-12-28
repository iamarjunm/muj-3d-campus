import type { SurfaceType } from '@/types/campus';

const CHILL_CHORDS: readonly number[][] = [
  [174.61, 220.0, 261.63, 329.63], // Fmaj7
  [164.81, 196.0, 246.94, 293.66], // Em7
  [146.83, 174.61, 220.0, 261.63], // Dm7
  [130.81, 164.81, 196.0, 246.94], // Cmaj7
];

export class CampusAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private breezeGain: GainNode | null = null;
  private fountainGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private chillGain: GainNode | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private initialized = false;
  public muted = false;
  public chillMusicOn = false;
  private stepAccum = 0;
  private birdTimer = 8.0;
  private beatTimer = 0;
  private beatStep = 0;
  private chillTimer = 0.2;
  private chillChordIdx = 0;

  unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => undefined);
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.45;
      this.master.connect(this.ctx.destination);
      this.setupAmbientLoops();
      this.initialized = true;
    } catch {
      // WebAudio unavailable
    }
  }

  private createNoiseBuffer(seconds = 3): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.04 * white) / 1.04;
      data[i] = last * 2.8;
    }
    return buf;
  }

  private setupAmbientLoops(): void {
    const ctx = this.ctx!;
    this.noiseBuf = this.createNoiseBuffer(3);

    // Gentle filtered desert breeze
    const breezeSrc = ctx.createBufferSource();
    breezeSrc.buffer = this.noiseBuf;
    breezeSrc.loop = true;
    const breezeFilter = ctx.createBiquadFilter();
    breezeFilter.type = 'bandpass';
    breezeFilter.frequency.value = 320;
    breezeFilter.Q.value = 0.65;
    this.breezeGain = ctx.createGain();
    this.breezeGain.gain.value = 0.045;
    breezeSrc.connect(breezeFilter).connect(this.breezeGain).connect(this.master!);
    breezeSrc.start();

    // Soft courtyard fountain hiss
    const fSrc = ctx.createBufferSource();
    fSrc.buffer = this.noiseBuf;
    fSrc.loop = true;
    const fFilter = ctx.createBiquadFilter();
    fFilter.type = 'highpass';
    fFilter.frequency.value = 1150;
    this.fountainGain = ctx.createGain();
    this.fountainGain.gain.value = 0;
    fSrc.connect(fFilter).connect(this.fountainGain).connect(this.master!);
    fSrc.start();

    // Separate gain busses for Oneiros concert beat & optional chill ambient campus music
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0;
    this.musicGain.connect(this.master!);

    this.chillGain = ctx.createGain();
    this.chillGain.gain.value = this.chillMusicOn ? 1 : 0;
    this.chillGain.connect(this.master!);
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.45, this.ctx.currentTime, 0.08);
    }
    return this.muted;
  }

  public getCaptureStream(): MediaStream | null {
    if (!this.initialized || !this.ctx || !this.master) return null;
    if (!this.recordDest) {
      this.recordDest = this.ctx.createMediaStreamDestination();
      this.master.connect(this.recordDest);
    }
    return this.recordDest.stream;
  }

  toggleChillMusic(): boolean {
    this.chillMusicOn = !this.chillMusicOn;
    if (this.chillGain && this.ctx) {
      this.chillGain.gain.setTargetAtTime(this.chillMusicOn ? 1 : 0, this.ctx.currentTime, 0.25);
    }
    if (this.chillMusicOn) {
      this.chillTimer = 0.05;
    }
    return this.chillMusicOn;
  }

  playFootstep(surface: SurfaceType = 'stone', sprinting = false): void {
    if (!this.initialized || this.muted || !this.ctx || !this.master || !this.noiseBuf) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;

    const filter = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    let cutoff = 550;
    let decay = 0.058;
    let vol = sprinting ? 0.062 : 0.044;
    let filterType: BiquadFilterType = 'bandpass';

    if (surface === 'marble') {
      cutoff = 900;
      decay = 0.046;
      vol = sprinting ? 0.065 : 0.048;
      filterType = 'bandpass';
      filter.Q.value = 1.4;
    } else if (surface === 'grass') {
      cutoff = 260;
      decay = 0.07;
      vol = sprinting ? 0.048 : 0.038;
      filterType = 'lowpass';
    } else if (surface === 'underpass') {
      cutoff = 700;
      decay = 0.068;
      vol = sprinting ? 0.065 : 0.05;
      filterType = 'bandpass';
      filter.Q.value = 1.8;
    } else if (surface === 'wood') {
      cutoff = 420;
      decay = 0.055;
      vol = sprinting ? 0.058 : 0.044;
      filterType = 'bandpass';
      filter.Q.value = 1.1;
    } else {
      filter.Q.value = 0.9;
    }

    filter.type = filterType;
    filter.frequency.setValueAtTime(cutoff + (Math.random() - 0.5) * 90, now);

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0008, now + decay);

    src.connect(filter).connect(g).connect(this.master);
    const maxOffset = Math.max(0.05, this.noiseBuf.duration - 0.15);
    src.start(now, Math.random() * maxOffset, decay + 0.03);
  }

  playChime(high = false): void {
    if (!this.initialized || this.muted || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const notes = high ? [587.33, 783.99, 1046.5] : [440, 554.37, 659.25];
    notes.forEach((f, idx) => {
      const ctx = this.ctx!;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = f;
      g.gain.setValueAtTime(0.001, now + idx * 0.09);
      g.gain.linearRampToValueAtTime(0.09, now + idx * 0.09 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.55);
      osc.connect(g).connect(this.master!);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.6);
    });
  }

  playMedallionChime(): void {
    if (!this.initialized || this.muted || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    // Bright celebratory ascending major-9th arpeggio: C5 - E5 - G5 - D6
    const notes = [523.25, 659.25, 783.99, 1174.66];
    notes.forEach((f, idx) => {
      const ctx = this.ctx!;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = f;
      const t0 = now + idx * 0.075;
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(0.11, t0 + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.72);
      osc.connect(g).connect(this.master!);
      osc.start(t0);
      osc.stop(t0 + 0.76);
    });
  }

  playSwish(): void {
    if (!this.initialized || this.muted || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    if (this.noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 1.6;
      filter.frequency.setValueAtTime(1600, now + 0.16);
      filter.frequency.exponentialRampToValueAtTime(3400, now + 0.36);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now + 0.16);
      g.gain.linearRampToValueAtTime(0.09, now + 0.22);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      src.connect(filter).connect(g).connect(this.master);
      src.start(now + 0.16, 0.2, 0.3);
    }
    this.playChime(true);
  }

  private playBirdChirp(): void {
    if (!this.initialized || this.muted || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const base = 1850 + Math.random() * 650;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.38, now + 0.08);
    osc.frequency.exponentialRampToValueAtTime(base * 1.08, now + 0.15);
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(0.013, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.17);
    osc.connect(g).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  private triggerChillChord(): void {
    if (!this.ctx || !this.chillGain || this.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const chord = CHILL_CHORDS[this.chillChordIdx % CHILL_CHORDS.length];
    this.chillChordIdx++;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 750;
    lp.Q.value = 0.7;
    lp.connect(this.chillGain);

    for (let i = 0; i < chord.length; i++) {
      const freq = chord[i];
      const tri = ctx.createOscillator();
      const sin = ctx.createOscillator();
      const voiceGain = ctx.createGain();
      tri.type = 'triangle';
      sin.type = 'sine';
      tri.frequency.value = freq;
      sin.frequency.value = freq * 2;

      const sinAtt = ctx.createGain();
      sinAtt.gain.value = 0.18;

      const amp = 0.045 / Math.sqrt(chord.length);
      voiceGain.gain.setValueAtTime(0.0004, now);
      voiceGain.gain.linearRampToValueAtTime(amp, now + 0.6);
      voiceGain.gain.exponentialRampToValueAtTime(0.0004, now + 4.2);

      tri.connect(voiceGain);
      sin.connect(sinAtt).connect(voiceGain);
      voiceGain.connect(lp);

      tri.start(now);
      sin.start(now);
      tri.stop(now + 4.3);
      sin.stop(now + 4.3);
    }
  }

  private triggerConcertBeat(): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const bassNotes = [110, 110, 130.8, 146.8, 98, 98, 123.5, 110];
    const chord = [220, 261.6, 329.6, 392];

    const kick = ctx.createOscillator();
    const kg = ctx.createGain();
    kick.frequency.setValueAtTime(145, now);
    kick.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    kg.gain.setValueAtTime(0.32, now);
    kg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    kick.connect(kg).connect(this.musicGain!);
    kick.start(now);
    kick.stop(now + 0.2);

    const bass = ctx.createOscillator();
    const bg = ctx.createGain();
    bass.type = 'sawtooth';
    const bf = ctx.createBiquadFilter();
    bf.type = 'lowpass';
    bf.frequency.value = 480;
    bass.frequency.value = bassNotes[this.beatStep % bassNotes.length];
    bg.gain.setValueAtTime(0.11, now);
    bg.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    bass.connect(bf).connect(bg).connect(this.musicGain!);
    bass.start(now);
    bass.stop(now + 0.25);

    if (this.beatStep % 2 === 0) {
      const lead = ctx.createOscillator();
      const lg = ctx.createGain();
      lead.type = 'triangle';
      lead.frequency.value =
        chord[Math.floor(this.beatStep / 2) % chord.length] * (this.beatStep % 8 === 0 ? 2 : 1);
      lg.gain.setValueAtTime(0.09, now);
      lg.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
      lead.connect(lg).connect(this.musicGain!);
      lead.start(now);
      lead.stop(now + 0.32);
    }
    this.beatStep++;
  }

  update(
    dt: number,
    playerPos: { x: number; y: number; z: number },
    nightFactor: number,
    concertMode: boolean,
    speed: number,
    surface: SurfaceType,
    sprinting: boolean,
    onGround: boolean
  ): void {
    if (
      !this.initialized ||
      !this.ctx ||
      !this.breezeGain ||
      !this.fountainGain ||
      !this.musicGain ||
      !this.chillGain
    ) {
      return;
    }

    const inTunnel = playerPos.y < -1.8 && Math.hypot(playerPos.x + 152, playerPos.z - 115) < 22;
    this.breezeGain.gain.setTargetAtTime(inTunnel ? 0.01 : 0.045, this.ctx.currentTime, 0.25);

    const fDist = Math.hypot(playerPos.x, playerPos.z - 50);
    const fVol = Math.max(0, 1 - fDist / 36) * 0.14;
    this.fountainGain.gain.setTargetAtTime(fVol, this.ctx.currentTime, 0.15);

    if (nightFactor < 0.35 && !inTunnel) {
      this.birdTimer -= dt;
      if (this.birdTimer <= 0) {
        this.playBirdChirp();
        this.birdTimer = 9 + Math.random() * 10;
      }
    }

    if (concertMode) {
      const cDist = Math.hypot(playerPos.x - 58, playerPos.z - 92);
      const mVol = Math.max(0.08, Math.min(0.6, 1.05 - cDist / 135));
      this.musicGain.gain.setTargetAtTime(mVol, this.ctx.currentTime, 0.12);
      this.chillGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
      this.beatTimer -= dt;
      if (this.beatTimer <= 0) {
        this.triggerConcertBeat();
        this.beatTimer = 0.26;
      }
    } else {
      this.musicGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.25);
      this.chillGain.gain.setTargetAtTime(this.chillMusicOn ? 1 : 0, this.ctx.currentTime, 0.25);
      if (this.chillMusicOn && !this.muted) {
        this.chillTimer -= dt;
        if (this.chillTimer <= 0) {
          this.triggerChillChord();
          this.chillTimer = 3.8;
        }
      }
    }

    if (onGround && speed > 1.2) {
      this.stepAccum += dt * (sprinting ? 3.1 : 2.05);
      if (this.stepAccum >= 1.0) {
        this.stepAccum -= 1.0;
        this.playFootstep(surface, sprinting);
      }
    } else {
      this.stepAccum = 0.65;
    }
  }

  dispose(): void {
    if (this.recordDest) {
      try {
        this.master?.disconnect(this.recordDest);
      } catch {
        // Ignore disconnect errors on shutdown
      }
      this.recordDest = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.noiseBuf = null;
    this.initialized = false;
  }
}
