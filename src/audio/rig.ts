import { clamp } from '../core/math.ts';
import type { EngineVoice } from './engine-voice.ts';
import type { TrainVoice, TramVoice } from './street-sounds.ts';
import { SIREN_VOICES, type SirenVoice } from './sirens.ts';

/** Distance between the ribs of an edge line, in px. */
const RIB_SPACING = 8;

/** The web audio graph. Takes numbers, knows nothing about the game. */
export class Rig {
  readonly context: AudioContext | OfflineAudioContext;
  private readonly master: GainNode;
  private readonly firing: OscillatorNode;
  private readonly chorus: OscillatorNode;
  private readonly crank: OscillatorNode;
  private readonly crankVolume: GainNode;
  private readonly engineTone: BiquadFilterNode;
  private readonly engineVolume: GainNode;
  private readonly breathTone: BiquadFilterNode;
  private readonly breathVolume: GainNode;
  private readonly motor: OscillatorNode;
  private readonly motorVolume: GainNode;
  private readonly screechTone: BiquadFilterNode;
  private readonly screechVolume: GainNode;
  private readonly roadTone: BiquadFilterNode;
  private readonly roadVolume: GainNode;
  private readonly windTone: BiquadFilterNode;
  private readonly windVolume: GainNode;
  private readonly rumble: OscillatorNode;
  private readonly rumbleVolume: GainNode;
  private readonly sirens: { horn: OscillatorNode; reed: OscillatorNode; tone: BiquadFilterNode; volume: GainNode; side: StereoPannerNode }[];
  private readonly rotorVolume: GainNode;
  private readonly hum: OscillatorNode;
  private readonly humVolume: GainNode;
  private readonly squealTone: BiquadFilterNode;
  private readonly squealVolume: GainNode;
  private readonly tramSide: StereoPannerNode;
  private readonly roarTone: BiquadFilterNode;
  private readonly roarVolume: GainNode;
  private readonly roarBeat: OscillatorNode;
  private readonly roarSide: StereoPannerNode;
  private readonly murmurTone: BiquadFilterNode;
  private readonly murmurVolume: GainNode;
  private readonly rainVolume: GainNode;
  private readonly noise: AudioBuffer;
  private lastCrash = 0;

  constructor(context: AudioContext | OfflineAudioContext, volume: number) {
    this.context = context;
    this.noise = this.createNoise();
    const limiter = context.createDynamicsCompressor();
    this.master = this.gain(volume);
    this.master.connect(limiter).connect(context.destination);

    // Every ignition, the same slightly off so that both beat against each other, and the uneven turn of the crank below.
    this.engineTone = this.filter('lowpass', 1.5);
    this.engineVolume = this.gain(0);
    const block = this.gain(0.6);
    this.firing = this.oscillator('sawtooth', block);
    this.chorus = this.oscillator('sawtooth', block);
    this.chorus.detune.value = 9;
    this.crankVolume = this.gain(0);
    this.crank = this.oscillator('square', this.crankVolume);
    this.crankVolume.connect(block);
    block.connect(this.createCrusher()).connect(this.engineTone).connect(this.engineVolume).connect(this.master);
    this.motorVolume = this.gain(0);
    this.motor = this.oscillator('triangle', this.motorVolume);
    this.motorVolume.connect(this.master);

    this.breathTone = this.filter('bandpass', 1.2);
    this.breathVolume = this.loopNoise(this.breathTone);
    this.screechTone = this.filter('bandpass', 5);
    this.screechVolume = this.loopNoise(this.screechTone);
    this.roadTone = this.filter('lowpass', 1);
    this.roadVolume = this.loopNoise(this.roadTone);
    this.windTone = this.filter('bandpass', 0.6);
    this.windVolume = this.loopNoise(this.windTone);

    const rumbleTone = this.filter('lowpass', 1);
    rumbleTone.frequency.value = 420;
    this.rumble = this.oscillator('square', rumbleTone);
    this.rumbleVolume = this.gain(0);
    rumbleTone.connect(this.rumbleVolume).connect(this.master);

    this.sirens = Array.from({ length: SIREN_VOICES }, () => {
      const tone = this.filter('lowpass', 1);
      const volume = this.gain(0);
      const side = context.createStereoPanner();
      const horn = this.oscillator('square', tone);
      const reed = this.oscillator('sawtooth', tone);
      reed.detune.value = 6;
      tone.connect(volume).connect(side).connect(this.master);
      return { horn, reed, tone, volume, side };
    });

    // A tram: the hum of its motors, and flanges that sing in bends.
    this.tramSide = context.createStereoPanner();
    this.tramSide.connect(this.master);
    const humTone = this.filter('lowpass', 2);
    humTone.frequency.value = 520;
    this.hum = this.oscillator('sawtooth', humTone);
    this.humVolume = this.gain(0);
    humTone.connect(this.humVolume).connect(this.tramSide);
    this.squealTone = this.filter('bandpass', 26);
    this.squealTone.frequency.value = 2350;
    this.squealVolume = this.loopNoise(this.squealTone, this.tramSide);
    // A train: the roar of its wheels, which swells with every joint of the rails.
    this.roarSide = context.createStereoPanner();
    this.roarSide.connect(this.master);
    const swell = this.gain(0.72);
    swell.connect(this.roarSide);
    const thump = this.gain(0.28);
    this.roarBeat = this.oscillator('sawtooth', thump);
    thump.connect(swell.gain);
    this.roarTone = this.filter('lowpass', 1.1);
    this.roarVolume = this.loopNoise(this.roarTone, swell);
    this.murmurTone = this.filter('lowpass', 0.7);
    this.murmurVolume = this.loopNoise(this.murmurTone);
    const rain = this.filter('bandpass', 0.35);
    rain.frequency.value = 2600;
    this.rainVolume = this.loopNoise(rain);

    // Blades chop the noise of the turbine.
    const wash = this.filter('lowpass', 0.8);
    wash.frequency.value = 340;
    const chopped = this.gain(0.5);
    const depth = this.gain(0.5);
    this.oscillator('sawtooth', depth).frequency.value = 13.4;
    depth.connect(chopped.gain);
    this.rotorVolume = this.gain(0);
    const turbine = context.createBufferSource();
    turbine.buffer = this.noise;
    turbine.loop = true;
    turbine.connect(wash).connect(chopped).connect(this.rotorVolume).connect(this.master);
    turbine.start();
  }

  setVolume(volume: number): void {
    this.glide(this.master.gain, volume, 0.03);
  }

  /** Without any fading. */
  jumpTo(volume: number): void {
    const { gain } = this.master;
    gain.cancelScheduledValues(this.context.currentTime);
    gain.setValueAtTime(volume, this.context.currentTime);
  }

  silence(): void {
    const loops = [this.engineVolume, this.motorVolume, this.breathVolume, this.screechVolume, this.roadVolume, this.windVolume, this.rumbleVolume,
      this.rotorVolume, this.humVolume, this.squealVolume, this.roarVolume, this.murmurVolume, this.rainVolume, ...this.sirens.map(({ volume }) => volume)];
    for (const { gain } of loops) this.glide(gain, 0, 0.04);
  }

  setEngine({ pitch, burble, tone, volume, breath, electric }: EngineVoice): void {
    this.glide(this.engineVolume.gain, electric ? 0 : volume, 0.025);
    this.glide(this.motorVolume.gain, electric ? volume : 0, 0.04);
    if (electric) {
      this.glide(this.motor.frequency, pitch, 0.03);
    } else {
      this.glide(this.firing.frequency, pitch, 0.02);
      this.glide(this.chorus.frequency, pitch, 0.02);
      this.glide(this.crank.frequency, pitch / 2, 0.02);
      this.glide(this.crankVolume.gain, burble, 0.05);
      this.glide(this.engineTone.frequency, clamp(tone, 100, 9000), 0.03);
    }
    this.glide(this.breathTone.frequency, 500 + pitch * 2.2, 0.05);
    this.glide(this.breathVolume.gain, breath * 0.22, 0.03);
  }

  /** `speed` in m/s. Tyres scream on hard ground and rumble on loose ground; wind drowns the engine at high speed. */
  setTyres(skid: number, speed: number, rough: number, soft: boolean): void {
    const pace = clamp(speed / 60, 0, 1.4);
    this.glide(this.screechTone.frequency, soft ? 320 : 1000 + pace * 600, 0.05);
    this.glide(this.screechVolume.gain, skid * (soft ? 0.25 : 0.42), 0.04);
    this.glide(this.roadTone.frequency, 180 + pace * 420 + rough * 260, 0.1);
    this.glide(this.roadVolume.gain, clamp(speed / 25, 0, 1) * (0.1 + pace * 0.1 + rough * 0.3), 0.08);
    this.glide(this.windTone.frequency, 420 + pace * 1100, 0.1);
    this.glide(this.windVolume.gain, clamp(pace * pace * 0.42, 0, 0.6), 0.12);
  }

  /** Tyres on the ribs of an edge line; the pitch follows the speed in px/s. */
  setRumble(speed: number): void {
    if (speed > 0) this.glide(this.rumble.frequency, clamp(speed / RIB_SPACING, 12, 90), 0.02);
    this.glide(this.rumbleVolume.gain, clamp(speed / 400, 0, 1) * 0.3, 0.015);
  }

  setSirens(voices: readonly SirenVoice[]): void {
    this.sirens.forEach(({ horn, reed, tone, volume, side }, i) => {
      const voice = voices[i];
      this.glide(volume.gain, voice?.volume ?? 0, 0.06);
      if (!voice) return;
      this.glide(horn.frequency, voice.pitch, 0.006);
      this.glide(reed.frequency, voice.pitch, 0.006);
      this.glide(tone.frequency, voice.tone, 0.08);
      this.glide(side.pan, voice.side, 0.08);
    });
  }

  setRotor(volume: number): void {
    this.glide(this.rotorVolume.gain, volume * 0.9, 0.1);
  }

  setTram(voice: TramVoice | null): void {
    this.glide(this.humVolume.gain, voice?.volume ?? 0, 0.1);
    this.glide(this.squealVolume.gain, (voice?.squeal ?? 0) * 9, 0.12);
    if (!voice) return;
    this.glide(this.hum.frequency, voice.hum, 0.08);
    this.glide(this.squealTone.frequency, 2150 + voice.hum * 1.1, 0.2);
    this.glide(this.tramSide.pan, voice.side, 0.1);
  }

  setTrain(voice: TrainVoice | null): void {
    this.glide(this.roarVolume.gain, voice?.volume ?? 0, 0.12);
    if (!voice) return;
    this.glide(this.roarTone.frequency, 170 + voice.pace * 1500 * (0.35 + voice.volume), 0.15);
    this.glide(this.roarBeat.frequency, voice.beat, 0.2);
    this.glide(this.roarSide.pan, voice.side, 0.15);
  }

  /** Other people's cars. */
  setMurmur(volume: number, speed: number): void {
    this.glide(this.murmurVolume.gain, volume, 0.12);
    this.glide(this.murmurTone.frequency, 210 + speed * 26, 0.15);
  }

  /** 1 in the heaviest rain. */
  setRain(rain: number): void {
    this.glide(this.rainVolume.gain, rain * 0.075, 0.4);
  }

  /** Two notes at once, a little different for every car. */
  horn(near: number, side: number, voice: number): void {
    const now = this.context.currentTime;
    const length = 0.22 + ((voice * 13) % 5) * 0.09;
    const volume = this.context.createGain();
    volume.gain.setValueAtTime(0.0001, now);
    volume.gain.linearRampToValueAtTime(near * 0.13, now + 0.015);
    volume.gain.setValueAtTime(near * 0.13, now + length);
    volume.gain.linearRampToValueAtTime(0.0001, now + length + 0.05);
    const tone = this.filter('lowpass', 1);
    tone.frequency.value = 900 + near * 2200;
    const pan = this.context.createStereoPanner();
    pan.pan.value = side;
    const base = 330 + ((voice * 29) % 9) * 14;
    for (const pitch of [base, base * 1.26]) {
      const reed = this.context.createOscillator();
      reed.type = 'square';
      reed.frequency.value = pitch;
      reed.connect(tone);
      reed.start(now);
      reed.stop(now + length + 0.06);
    }
    tone.connect(volume).connect(pan).connect(this.master);
  }

  /** The horns on the roof of a train, the high one first. */
  whistle(near: number, side: number): void {
    const pan = this.context.createStereoPanner();
    pan.pan.value = side;
    const tone = this.filter('lowpass', 1);
    tone.frequency.value = 700 + near * 2600;
    tone.connect(pan).connect(this.master);
    for (const [pitch, after, seconds] of [[660, 0, 0.62], [370, 0.6, 0.85]]) {
      const now = this.context.currentTime + after;
      const volume = this.context.createGain();
      volume.gain.setValueAtTime(0.0001, now);
      volume.gain.linearRampToValueAtTime(near * 0.17, now + 0.05);
      volume.gain.setValueAtTime(near * 0.17, now + seconds - 0.08);
      volume.gain.linearRampToValueAtTime(0.0001, now + seconds);
      volume.connect(tone);
      for (const overtone of [1, 2.01, 3.02]) {
        const reed = this.context.createOscillator();
        reed.type = overtone === 1 ? 'sawtooth' : 'triangle';
        reed.frequency.value = pitch * overtone;
        reed.connect(volume);
        reed.start(now);
        reed.stop(now + seconds);
      }
    }
  }

  /** The bell under a tram: two strokes on bronze. */
  bell(near: number, side: number): void {
    const pan = this.context.createStereoPanner();
    pan.pan.value = side;
    pan.connect(this.master);
    for (const stroke of [0, 0.19]) {
      const now = this.context.currentTime + stroke;
      // Overtones of a bell do not line up.
      for (const [pitch, loud, seconds] of [[880, 1, 0.9], [1768, 0.55, 0.5], [2460, 0.4, 0.32], [3560, 0.22, 0.2]]) {
        const tone = this.context.createOscillator();
        tone.frequency.value = pitch;
        const volume = this.context.createGain();
        volume.gain.setValueAtTime(0, now);
        volume.gain.linearRampToValueAtTime(near * loud * 0.13, now + 0.004);
        volume.gain.exponentialRampToValueAtTime(0.0001, now + seconds);
        tone.connect(volume).connect(pan);
        tone.start(now);
        tone.stop(now + seconds);
      }
    }
  }

  /** A tyre bursts. */
  burst(): void {
    const now = this.context.currentTime;
    const pop = this.context.createBufferSource();
    pop.buffer = this.noise;
    pop.playbackRate.value = 1.4;
    const tone = this.filter('bandpass', 0.8);
    tone.frequency.setValueAtTime(1800, now);
    tone.frequency.exponentialRampToValueAtTime(240, now + 0.18);
    pop.connect(tone).connect(this.fade(0.8, now, 0.22)).connect(this.master);
    pop.start(now, Math.random());
    pop.stop(now + 0.22);
  }

  /** The next gear bites: a thump, and a hiss of air from strong engines. */
  shift(cylinders: number): void {
    const now = this.context.currentTime;
    const thump = this.context.createOscillator();
    thump.frequency.setValueAtTime(95, now);
    thump.frequency.exponentialRampToValueAtTime(42, now + 0.1);
    thump.connect(this.fade(0.32, now, 0.12)).connect(this.master);
    thump.start(now);
    thump.stop(now + 0.12);
    if (cylinders < 6) return;
    const hiss = this.context.createBufferSource();
    hiss.buffer = this.noise;
    const hissTone = this.filter('highpass', 0.7);
    hissTone.frequency.value = 2600;
    hiss.connect(hissTone).connect(this.fade(0.09, now, 0.16)).connect(this.master);
    hiss.start(now, Math.random());
    hiss.stop(now + 0.16);
  }

  crash(force: number): void {
    const { context } = this;
    const now = context.currentTime;
    // Scraping causes dozens of hits per second; keep them apart.
    if (now - this.lastCrash < 0.06) return;
    this.lastCrash = now;
    const length = 0.1 + force * 0.45;

    const crunch = context.createBufferSource();
    crunch.buffer = this.noise;
    crunch.playbackRate.value = 0.5 + Math.random() * 0.4;
    const crunchTone = context.createBiquadFilter();
    crunchTone.type = 'lowpass';
    crunchTone.frequency.setValueAtTime(1200 + force * 4200, now);
    crunchTone.frequency.exponentialRampToValueAtTime(260, now + length);
    crunch.connect(crunchTone).connect(this.fade(0.2 + force * 0.7, now, length)).connect(this.master);
    crunch.start(now, Math.random());
    crunch.stop(now + length);

    if (force > 0.4) {
      const glass = context.createBufferSource();
      glass.buffer = this.noise;
      glass.playbackRate.value = 2.6 + Math.random();
      const glassTone = this.filter('highpass', 2);
      glassTone.frequency.value = 4200;
      glass.connect(glassTone).connect(this.fade(force * 0.22, now + 0.03, 0.35 + force * 0.4)).connect(this.master);
      glass.start(now + 0.03, Math.random());
      glass.stop(now + 0.8);
    }

    const thud = context.createOscillator();
    thud.type = 'square';
    thud.frequency.setValueAtTime(130, now);
    thud.frequency.exponentialRampToValueAtTime(34, now + length * 0.7);
    thud.connect(this.fade(0.12 + force * 0.4, now, length * 0.7)).connect(this.master);
    thud.start(now);
    thud.stop(now + length);
  }

  private glide(param: AudioParam, value: number, seconds: number): void {
    param.setTargetAtTime(value, this.context.currentTime, seconds);
  }

  private fade(volume: number, now: number, length: number): GainNode {
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + length);
    return gain;
  }

  private gain(value: number): GainNode {
    const node = this.context.createGain();
    node.gain.value = value;
    return node;
  }

  private filter(type: BiquadFilterType, quality: number): BiquadFilterNode {
    const node = this.context.createBiquadFilter();
    node.type = type;
    node.Q.value = quality;
    return node;
  }

  private oscillator(type: OscillatorType, target: AudioNode): OscillatorNode {
    const node = this.context.createOscillator();
    node.type = type;
    node.connect(target);
    node.start();
    return node;
  }

  /** Endless noise through a filter. Returns its volume. */
  private loopNoise(tone: BiquadFilterNode, target: AudioNode = this.master): GainNode {
    const source = this.context.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const volume = this.gain(0);
    source.connect(tone).connect(volume).connect(target);
    source.start();
    return volume;
  }

  /** Two seconds of noise at a quarter of the sample rate, for the grit of old sound chips. */
  private createNoise(): AudioBuffer {
    const { context } = this;
    const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const data = buffer.getChannelData(0);
    let value = 0;
    for (let i = 0; i < data.length; i++) {
      if (i % 4 === 0) value = Math.random() * 2 - 1;
      data[i] = value;
    }
    return buffer;
  }

  /** Rounds the wave to a few steps, like an 8-bit sample. */
  private createCrusher(): WaveShaperNode {
    const shaper = this.context.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      curve[i] = Math.round(Math.tanh(x * 1.6) * 12) / 12;
    }
    shaper.curve = curve;
    return shaper;
  }
}
