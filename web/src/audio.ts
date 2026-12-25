// The music is two recordings by Scott Buckley (see CREDITS.md); the voices are in voice.ts.
// Every other sound is synthesized here, and shares one master volume with the music.
import { store } from "./store.ts";

let ctx: AudioContext | null = null;
let master: GainNode;
let score: GainNode; // all the music
let music: GainNode;
const MUSIC = 0.75, UNDER_VOICE = 0.3;
let muted = store.getItem("yonder.muted") === "1";

export const isMuted = () => muted;

export function initAudio() {
  if (ctx) {
    if (ctx.state === "suspended") void ctx.resume();
    return follow();
  }
  ctx = new AudioContext();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 1;
  master.connect(ctx.destination);
  score = ctx.createGain();
  score.connect(master);
  music = ctx.createGain();
  music.gain.value = 0;
  music.connect(score);
  theme();
  dockTrack();
  loadCrash();
  level(2); // fade in, to the lower level if someone is already speaking
}

export function setMuted(m: boolean, keep = true) {
  muted = m;
  if (keep) store.setItem("yonder.muted", m ? "1" : "0");
  if (!ctx) return;
  master.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.1);
  if (m) setTimeout(follow, 500); // once it has faded out
  else follow();
}

let ducked = false;
/** lower the music while the narrator speaks */
export function duck(on: boolean) {
  ducked = on;
  level(0.4);
}
function level(sec: number) {
  if (!ctx) return;
  music.gain.setTargetAtTime(docking ? 0 : ducked ? UNDER_VOICE : MUSIC, ctx.currentTime, sec);
  dockGain?.gain.setTargetAtTime(docking ? DOCKING * (ducked ? 0.4 : 1) : 0, ctx.currentTime, sec);
}

// --- The recordings. Neither is fetched, nor plays on, while nobody could hear it. ---
const HIT = 52.1; // seconds into the docking track: the whole orchestra comes in
const DOCKING = 0.9;
let docking = false, approaching = false, dockStop = 0;
let journey: HTMLAudioElement | null = null; // null: it could not be loaded, the drone plays instead
let dockEl: HTMLAudioElement | null = null; // null: it could not be loaded, the pulse plays instead
let dockGain: GainNode | null = null;
const audible = () => !muted && !document.hidden;

function recording(file: string) {
  const a = new Audio();
  a.preload = "none";
  a.src = `${import.meta.env.BASE_URL}music/${file}.m4a`;
  return a;
}
function theme() {
  const a = (journey = recording("aphelion"));
  a.loop = true;
  a.addEventListener("error", () => ((journey = null), drone()), { once: true });
  even(a).connect(music);
  document.addEventListener("visibilitychange", follow);
  follow();
}
function dockTrack() {
  const a = (dockEl = recording("simulacra"));
  a.addEventListener("error", noDockTrack);
  a.addEventListener("ended", () => {
    a.currentTime = 0;
    if (approaching) startDock(a);
  });
  dockGain = gain(0);
  even(a).connect(dockGain).connect(score);
}
function noDockTrack() {
  clearTimeout(dockStop);
  dockEl = null;
  approaching = docking = false;
  level(0.5);
}
/** Play what should be heard now, and rest what can't be. A play() cut short by a pause is no failure. */
function follow() {
  if (!audible()) return journey?.pause(), dockEl?.pause();
  journey?.play().catch(() => {});
  if (dockEl && approaching) startDock(dockEl);
}
/** Somebody is taking the controls: have the docking track ready by the time they reach the station. */
export function readyDock() {
  if (dockEl && audible()) dockEl.preload = "auto";
}
function startDock(a: HTMLAudioElement) {
  if (audible()) a.play().then(() => {
    if (!approaching) return;
    docking = true;
    level(0.5);
  }, () => {});
}
/** Safe to call every frame. Turned on again before it has faded out, the track carries on; after that it starts over. */
function playDockTrack(a: HTMLAudioElement, on: boolean) {
  if (on === approaching) return;
  approaching = on;
  clearTimeout(dockStop);
  if (on) return startDock(a);
  docking = false;
  level(1.5);
  dockStop = window.setTimeout(() => (a.pause(), (a.currentTime = 0)), 7000); // once faded out
}
/** Lifts the soft parts and holds the loud ones, so the music is always there. */
function even(a: HTMLAudioElement) {
  const c = ctx!.createDynamicsCompressor();
  c.threshold.value = -24;
  c.ratio.value = 4;
  c.knee.value = 12;
  c.release.value = 0.4;
  return ctx!.createMediaElementSource(a).connect(c);
}

let pulse: GainNode | null = null; // the docking pulse, silent until an approach
/** On an approach to the port, a slow heartbeat of a chord joins the drone. Safe to call every frame. */
export function dockMusic(on: boolean) {
  if (dockEl) return playDockTrack(dockEl, on);
  if (!ctx || (!pulse && !on)) return;
  if (!pulse) {
    const c = ctx, beat = gain(0.5), low = filter("lowpass", 900);
    pulse = gain(0);
    low.connect(beat).connect(pulse).connect(music);
    for (const [f, g] of [[110, 0.3], [164.81, 0.22], [220, 0.16], [246.94, 0.1]]) {
      const o = c.createOscillator();
      o.type = "triangle";
      o.frequency.value = f;
      o.connect(gain(g)).connect(low);
      o.start();
    }
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.9;
    lfo.connect(gain(0.5)).connect(beat.gain);
    lfo.start();
  }
  pulse.gain.setTargetAtTime(on ? 0.9 : 0, ctx.currentTime, on ? 1.2 : 1.5);
}

function noiseBuffer(sec: number) {
  const b = ctx!.createBuffer(1, ctx!.sampleRate * sec, ctx!.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

function drone() {
  const c = ctx!;
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 420;
  lp.Q.value = 2;
  lp.connect(music);
  // A1 + E2 + A2, slightly detuned, a slow breathing filter
  for (const [f, det, g] of [[55, -6, 0.5], [82.4, 4, 0.3], [110, 7, 0.22], [164.8, -3, 0.08]]) {
    const o = c.createOscillator();
    o.type = f < 100 ? "sawtooth" : "triangle";
    o.frequency.value = f;
    o.detune.value = det;
    const gn = c.createGain();
    gn.gain.value = g * 0.25;
    o.connect(gn).connect(lp);
    o.start();
  }
  const lfo = c.createOscillator();
  lfo.frequency.value = 0.05;
  const lg = c.createGain();
  lg.gain.value = 220;
  lfo.connect(lg).connect(lp.frequency);
  lfo.start();
  // faint cosmic hiss
  const n = c.createBufferSource();
  n.buffer = noiseBuffer(4);
  n.loop = true;
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 2400;
  bp.Q.value = 0.6;
  const ng = c.createGain();
  ng.gain.value = 0.009;
  n.connect(bp).connect(ng).connect(music);
  n.start();
}

export function warpSound(sec = 3) {
  if (!ctx) return;
  const c = ctx, t = c.currentTime;
  const n = c.createBufferSource();
  n.buffer = noiseBuffer(sec + 1);
  const bp = c.createBiquadFilter();
  bp.type = "bandpass";
  bp.Q.value = 4;
  bp.frequency.setValueAtTime(200, t);
  bp.frequency.exponentialRampToValueAtTime(3200, t + sec);
  const g = c.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.5, t + sec * 0.85);
  g.gain.exponentialRampToValueAtTime(0.001, t + sec + 0.8);
  n.connect(bp).connect(g).connect(master);
  n.start(t);
  // rumble + arrival thump
  const o = c.createOscillator();
  o.type = "sine";
  o.frequency.setValueAtTime(38, t);
  o.frequency.linearRampToValueAtTime(60, t + sec);
  o.frequency.exponentialRampToValueAtTime(28, t + sec + 1.2);
  const og = c.createGain();
  og.gain.setValueAtTime(0, t);
  og.gain.linearRampToValueAtTime(0.6, t + sec);
  og.gain.exponentialRampToValueAtTime(0.001, t + sec + 1.6);
  o.connect(og).connect(master);
  o.start(t);
  o.stop(t + sec + 1.7);
}

/** A hum that climbs while a beacon charges. Returns how to end it. */
export function chargeSound(): () => void {
  if (!ctx) return () => {};
  const c = ctx, t = c.currentTime, g = c.createGain(), low = c.createBiquadFilter();
  low.type = "lowpass";
  low.frequency.setValueAtTime(180, t);
  low.frequency.exponentialRampToValueAtTime(1400, t + 12);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.09, t + 5);
  const tones = [65.4, 98.2, 131.2].map((f) => {
    const o = c.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * 2, t + 14);
    o.connect(low);
    o.start(t);
    return o;
  });
  low.connect(g).connect(master);
  return () => {
    const now = c.currentTime;
    g.gain.cancelScheduledValues(now);
    g.gain.setTargetAtTime(0, now, 0.12);
    tones.forEach((o) => o.stop(now + 1));
  };
}

export function beaconSound() {
  if (!ctx) return;
  const c = ctx, t = c.currentTime;
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
    const o = c.createOscillator();
    o.type = "sine";
    o.frequency.value = f;
    const g = c.createGain();
    const s = t + i * 0.18;
    g.gain.setValueAtTime(0, s);
    g.gain.linearRampToValueAtTime(0.18, s + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, s + 2.4);
    o.connect(g).connect(master);
    o.start(s);
    o.stop(s + 2.5);
  });
}

/** Two notes that settle into one chord: two stars joined. */
export function meetSound() {
  if (!ctx) return;
  const c = ctx, t = c.currentTime;
  [[392, 440], [587.33, 554.37]].forEach(([from, to], i) => {
    const o = c.createOscillator(), g = c.createGain(), s = t + i * 0.16;
    o.type = "sine";
    o.frequency.setValueAtTime(from, s);
    o.frequency.exponentialRampToValueAtTime(to, s + 0.7);
    g.gain.setValueAtTime(0, s);
    g.gain.linearRampToValueAtTime(0.12, s + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, s + 2);
    o.connect(g).connect(master);
    o.start(s);
    o.stop(s + 2.1);
  });
}

export function tick() {
  if (!ctx) return;
  const c = ctx, t = c.currentTime;
  const o = c.createOscillator();
  o.type = "square";
  o.frequency.value = 1800;
  const g = c.createGain();
  g.gain.setValueAtTime(0.03, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + 0.05);
}

function filter(type: BiquadFilterType, f: number, q = 0.8) {
  const b = ctx!.createBiquadFilter();
  b.type = type;
  b.frequency.value = f;
  b.Q.value = q;
  return b;
}
function gain(v: number) {
  const g = ctx!.createGain();
  g.gain.value = v;
  return g;
}

/** Lander engine, live while flying: a low idle hum, a main-engine roar that follows the throttle, and the
 *  hiss of the attitude thrusters with a puff each time they fire. set() runs every frame. */
export function engineSound() {
  if (!ctx) return null;
  const c = ctx, out = c.createGain(), sources: AudioScheduledSourceNode[] = [];
  out.gain.setValueAtTime(0, c.currentTime);
  out.gain.linearRampToValueAtTime(0.2, c.currentTime + 0.8); // the whole ship's volume: full thrust sits just under the docking music
  out.connect(master);
  const loop = () => {
    const n = c.createBufferSource();
    n.buffer = noiseBuffer(3);
    n.loop = true;
    n.start();
    sources.push(n);
    return n;
  };
  // idle hum: three low saws that beat slowly against each other
  const humF = filter("lowpass", 150), hum = gain(0.05);
  humF.connect(hum).connect(out);
  for (const f of [46, 46.6, 69.3]) {
    const o = c.createOscillator();
    o.type = "sawtooth";
    o.frequency.value = f;
    o.connect(humF);
    o.start();
    sources.push(o);
  }
  // main engine: low noise roar that opens up with the throttle, over a sub rumble
  const roarF = filter("lowpass", 260), roar = gain(0);
  loop().connect(roarF).connect(roar).connect(out);
  const sub = c.createOscillator(), subG = gain(0);
  sub.frequency.value = 36;
  sub.connect(subG).connect(out);
  sub.start();
  sources.push(sub);
  // attitude thrusters: a bright hiss
  const rcsF = filter("bandpass", 3200, 0.9), rcs = gain(0);
  loop().connect(rcsF).connect(rcs).connect(out);
  let firing = false;
  const puff = () => {
    const t = c.currentTime, n = c.createBufferSource(), g = gain(0);
    n.buffer = noiseBuffer(0.2);
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    n.connect(filter("highpass", 1800)).connect(g).connect(out);
    n.start(t);
  };
  return {
    set(main: number, att: number) {
      const t = c.currentTime;
      roar.gain.setTargetAtTime(main * 0.4, t, 0.12);
      roarF.frequency.setTargetAtTime(260 + main * 900, t, 0.15);
      subG.gain.setTargetAtTime(main * 0.3, t, 0.15);
      sub.frequency.setTargetAtTime(34 + main * 16, t, 0.2);
      hum.gain.setTargetAtTime(0.05 + main * 0.03, t, 0.3);
      rcs.gain.setTargetAtTime(att * 0.06, t, 0.03);
      if (att > 0.05 && !firing) puff();
      firing = att > 0.05;
    },
    stop() {
      const t = c.currentTime;
      out.gain.setTargetAtTime(0, t, 0.25);
      sources.forEach((s) => s.stop(t + 1.5));
    },
  };
}

/** Docking latch: a deep thump through the hull, then two metal clanks as the latches close. */
export function latchSound() {
  if (!ctx) return;
  const c = ctx, t = c.currentTime;
  const o = c.createOscillator(), g = c.createGain();
  o.frequency.setValueAtTime(120, t);
  o.frequency.exponentialRampToValueAtTime(42, t + 0.3);
  g.gain.setValueAtTime(0.35, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + 0.65);
  [0.22, 0.42].forEach((d) =>
    [610, 947, 1420].forEach((f, i) => {
      const m = c.createOscillator(), mg = c.createGain();
      m.type = "triangle";
      m.frequency.value = f;
      mg.gain.setValueAtTime(0.09 / (i + 1), t + d);
      mg.gain.exponentialRampToValueAtTime(0.0005, t + d + 0.35);
      m.connect(mg).connect(master);
      m.start(t + d);
      m.stop(t + d + 0.4);
    }),
  );
}

let crash: AudioBuffer[] = []; // the strike, then three ship bumps; empty until the worker has them ready
function loadCrash() {
  const w = new Worker(new URL("./crash.worker.ts", import.meta.url), { type: "module" });
  w.onmessage = (e: MessageEvent<[Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>][]>) => {
    crash = e.data.map(([l, r]) => {
      const b = ctx!.createBuffer(2, l.length, ctx!.sampleRate);
      b.copyToChannel(l, 0);
      b.copyToChannel(r, 1);
      return b;
    });
    w.terminate();
  };
  w.postMessage(ctx!.sampleRate);
}

/** The asteroid hitting the station. */
export function strikeSound() {
  if (dockEl) dockEl.currentTime = HIT; // the orchestra comes down with it
  if (!ctx || !crash.length) return;
  const n = ctx.createBufferSource(), g = ctx.createGain();
  n.buffer = crash[0];
  g.gain.value = 0.33;
  n.connect(g).connect(master);
  n.start();
}

/** The burning asteroid on its way down: the roar and crackle of the fire, a howl that drops in pitch as it falls, and a
 *  rumble underneath. Silent until set() says how it is heard from where the camera stands. */
export function fallSound() {
  if (!ctx) return null;
  const c = ctx, out = gain(0), pan = c.createStereoPanner(), sources: AudioScheduledSourceNode[] = [];
  pan.connect(out).connect(master);
  score.gain.setTargetAtTime(0.4, c.currentTime + 2.5, 0.5); // the music makes room as the rock comes in
  const loop = (buffer: AudioBuffer) => {
    const n = c.createBufferSource();
    n.buffer = buffer;
    n.loop = true;
    n.start();
    sources.push(n);
    return n;
  };
  const tone = (f: number) => {
    const o = c.createOscillator();
    o.frequency.value = f;
    o.start();
    sources.push(o);
    return o;
  };
  const noise = noiseBuffer(3), pops = c.createBuffer(1, c.sampleRate * 2.3, c.sampleRate), d = pops.getChannelData(0);
  for (let n = 0; n < 130; n++) {
    const at = Math.floor(Math.random() * d.length), fade = c.sampleRate * (0.0006 + 0.005 * Math.random() ** 2), a = 0.1 + 0.9 * Math.random() ** 4;
    for (let i = 0; i < fade * 6 && at + i < d.length; i++) d[at + i] += a * (Math.random() * 2 - 1) * Math.exp(-i / fade);
  }
  // fire: a wide roar over a body of flame, both fluttering, with pops on top
  const flutter = gain(0.8), roarF = filter("lowpass", 600, 0.4);
  for (const [f, a] of [[4.3, 0.14], [7.9, 0.1], [12.7, 0.08]]) tone(f).connect(gain(a)).connect(flutter.gain);
  loop(noise).connect(roarF).connect(gain(0.5)).connect(flutter);
  loop(noise).connect(filter("bandpass", 170, 0.9)).connect(gain(1.5)).connect(flutter);
  flutter.connect(pan);
  const crackle = gain(0);
  loop(pops).connect(filter("highpass", 900)).connect(crackle).connect(pan);
  // the fall: two thin bands of noise a fifth apart, singing like a shell
  const howl = gain(0), bands = [filter("bandpass", 1300, 16), filter("bandpass", 1950, 18)];
  for (const b of bands) loop(noise).connect(b).connect(howl);
  howl.connect(pan);
  const deep = tone(36), deepG = gain(0);
  deep.connect(deepG).connect(pan);
  return {
    /** near: how much of the picture it fills; k: how far it has fallen; closing: speed towards the camera, -1 to 1; side: -1 left to 1 right */
    set(near: number, k: number, closing: number, side: number) {
      const t = c.currentTime, shift = 1 + 0.28 * closing, f = 1300 * (190 / 1300) ** k * shift;
      out.gain.setTargetAtTime(0.5 * (0.2 + 0.8 * near) * (0.85 + 0.15 * k), t, 0.05);
      roarF.frequency.setTargetAtTime((500 + 2600 * near) * shift, t, 0.05);
      crackle.gain.setTargetAtTime(1.1 * near, t, 0.05);
      bands.forEach((b, i) => b.frequency.setTargetAtTime(f * (1 + i / 2), t, 0.04));
      howl.gain.setTargetAtTime(2.2 + 1.6 * k, t, 0.1);
      deep.frequency.setTargetAtTime(34 + 26 * k, t, 0.1);
      deepG.gain.setTargetAtTime(0.25 + 0.5 * k, t, 0.1);
      pan.pan.setTargetAtTime(0.7 * side, t, 0.05);
    },
    stop() {
      const t = c.currentTime;
      out.gain.setTargetAtTime(0, t, 0.05); // the blow drowns it
      score.gain.cancelScheduledValues(t); // skipped before the dip
      score.gain.setTargetAtTime(1, t, 0.3);
      sources.forEach((s) => s.stop(t + 0.6));
    },
  };
}

/** The lander knocking against something at so many m/s: a soft, dull nudge when slow, a full crash when fast. */
export function bumpSound(speed: number) {
  if (!ctx || !crash.length) return;
  const hard = Math.min(1, Math.sqrt(speed / 250)), n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  n.buffer = crash[1 + Math.floor(Math.random() * 3)];
  n.playbackRate.value = 1.12 - 0.3 * hard + Math.random() * 0.08; // heavier blows sound bigger
  f.type = "lowpass";
  f.frequency.value = 500 + 15000 * hard * hard;
  g.gain.value = 0.1 + 0.25 * hard;
  n.connect(f).connect(g).connect(master);
  n.start();
}
