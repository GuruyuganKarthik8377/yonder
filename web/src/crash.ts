// Crash sounds, worked out sample by sample (no recordings). A crash is not one tone but thousands of small events:
// a crack, the thud of the mass behind it, rock and metal breaking grain by grain, plate tearing in a stick-slip
// screech, the whole hull ringing at its own unrelated pitches, pieces landing late, and the space around it answering.
// Runs in crash.worker.ts, and plain Node for the test.

export type Stereo = [Float32Array, Float32Array];
interface Mode { f: number; tau: number; a: number } // tau: seconds to fall to 37%

class Mix {
  l: Float32Array;
  r: Float32Array;
  sr: number;
  private seed: number;
  constructor(sr: number, sec: number, seed: number) {
    this.sr = sr;
    this.l = new Float32Array(Math.ceil(sr * sec));
    this.r = new Float32Array(this.l.length);
    this.seed = seed;
  }
  rnd(a = 0, b = 1) { // repeatable, so the test hears what the player hears
    this.seed = (this.seed + 0x6d2b79f5) | 0;
    let t = Math.imul(this.seed ^ (this.seed >>> 15), 1 | this.seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return a + (b - a) * (((t ^ (t >>> 14)) >>> 0) / 4294967296);
  }
  /** Add what wave gives for each sample, from at, for sec seconds. pan -1..1. */
  add(at: number, sec: number, pan: number, wave: (t: number, i: number) => number) {
    const from = Math.floor(at * this.sr), n = Math.min(Math.floor(sec * this.sr), this.l.length - from);
    const gl = Math.cos(((pan + 1) * Math.PI) / 4), gr = Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = 0; i < n; i++) {
      const v = wave(i / this.sr, i);
      this.l[from + i] += v * gl;
      this.r[from + i] += v * gr;
    }
  }
  /** Something struck once: each of its modes rings and dies at its own pace. */
  ring(at: number, modes: Mode[], amp: number, pan: number) {
    for (const m of modes) {
      if (m.f > this.sr * 0.45) continue;
      const w = (2 * Math.PI * m.f) / this.sr, d = Math.exp(-1 / (m.tau * this.sr)), k = 2 * d * Math.cos(w), dd = d * d;
      let y1 = 0, y2 = -Math.sin(w) / d; // a damped sine by recurrence: no sin() per sample
      this.add(at, m.tau * 6.5, pan, () => {
        const y = k * y1 - dd * y2;
        y2 = y1;
        y1 = y;
        return y * m.a * amp;
      });
    }
  }
  /** One bit breaking: a spit of noise round a pitch. */
  grain(at: number, f: number, q: number, tau: number, amp: number, pan: number) {
    const band = this.band(f, q);
    this.add(at, tau * 6, pan, (t) => band(this.rnd(-1, 1)) * Math.exp(-t / tau) * amp);
  }
  /** Band-pass whose pitch may move while it runs. */
  band(f0: number, q: number) {
    let lo = 0, bd = 0;
    const damp = 1 / q, max = this.sr * 0.15;
    return (x: number, f = f0) => {
      const g = 2 * Math.sin((Math.PI * Math.min(f, max)) / this.sr);
      lo += g * bd;
      bd += g * (x - lo - damp * bd);
      return bd * damp;
    };
  }
  /** Metal dragged and torn: it sticks, strains and lets go at an uneven rate, and every slip rings the plate, whose
   *  pitch bends with the strain. loud: how loud it is on average (RMS). */
  tear(at: number, sec: number, rate: (k: number) => number, force: (k: number) => number, modes: Mode[], pan: number, rasp: number, loud: number) {
    const bank = modes.map((m) => ({ m, d: Math.exp(-1 / (m.tau * this.sr)), c: 0, g: 0, y1: 0, y2: 0, own: this.rnd(0.4, 1.6) }));
    const out = new Float32Array(Math.ceil((sec + 0.6) * this.sr));
    let next = 0, push = 0, wander = 0, bend = 0, power = 0;
    for (let i = 0; i < out.length; i++) {
      const t = i / this.sr, k = Math.min(1, t / sec), on = t < sec ? force(k) : 0;
      push *= 0.86; // a slip lasts a few samples
      if (on > 0 && t >= next) {
        wander = Math.max(-0.6, Math.min(0.8, wander * 0.95 + this.rnd(-0.16, 0.16)));
        next = t + ((1 / rate(k)) * this.rnd(0.5, 1.5)) / (1 + wander);
        push = on * this.rnd(0.2, 1) * (this.rnd() < 0.05 ? 2.6 : 1);
      }
      if (i % 48 === 0) {
        bend += (wander - bend) * 0.06;
        for (const b of bank) {
          const w = (2 * Math.PI * Math.min(b.m.f * (1 + 0.22 * bend * b.own), this.sr * 0.45)) / this.sr;
          b.c = 2 * b.d * Math.cos(w);
          b.g = b.m.a * Math.sin(w);
        }
      }
      const x = push + this.rnd(-1, 1) * on * rasp;
      let v = 0;
      for (const b of bank) {
        const y = b.c * b.y1 - b.d * b.d * b.y2 + b.g * x;
        b.y2 = b.y1;
        b.y1 = y;
        v += y;
      }
      out[i] = v;
      power += v * v;
    }
    const gain = loud / Math.sqrt(power / out.length);
    this.add(at, sec + 0.6, pan, (_, i) => out[i] * gain);
  }
  /** The space around it: eight crossed echoes that thin out and darken. */
  room(wet: number, sec: number) {
    const n = this.l.length, len = [1427, 1777, 2137, 2473, 2903, 3331, 3767, 4211].map((v) => Math.round((v * this.sr) / 48000));
    const line = len.map((v) => new Float32Array(v)), fb = len.map((v) => 0.001 ** (v / this.sr / sec)), low = new Float32Array(8), o = new Float32Array(8);
    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let j = 0; j < 8; j++) sum += o[j] = low[j] += 0.42 * (line[j][i % len[j]] * fb[j] - low[j]); // high notes fade first
      const inl = this.l[i], inr = this.r[i];
      for (let j = 0; j < 8; j++) line[j][i % len[j]] = o[j] - sum / 4 + (j & 1 ? inr : inl) * 0.5;
      this.l[i] = inl + wet * (o[0] - o[2] + o[4] - o[6]);
      this.r[i] = inr + wet * (o[1] - o[3] + o[5] - o[7]);
    }
  }
  /** Overload it like a hit too loud for the microphone, then level it. */
  finish(drive: number, peak: number): Stereo {
    const n = this.l.length;
    let top = 0;
    for (const c of [this.l, this.r]) {
      let slow = 0, body = 0;
      for (let i = 0; i < n; i++) {
        slow += (c[i] - slow) * (110 / this.sr); // take out anything below hearing
        body += (c[i] - body) * (7500 / this.sr); // all but the bite above about 1200 Hz, which is then turned up
        c[i] = Math.tanh((c[i] - slow + (c[i] - body) * 1.3) * drive);
        top = Math.max(top, Math.abs(c[i]));
      }
    }
    const fade = this.sr * 0.25;
    for (const c of [this.l, this.r]) for (let i = 0; i < n; i++) c[i] *= (peak / top) * Math.min(1, (n - 1 - i) / fade);
    return [this.l, this.r];
  }
  /** The modes of a big plate or beam: close together, never in tune with each other. */
  plate(low: number, high: number, n: number, tau: number): Mode[] {
    return Array.from({ length: n }, (_, i) => {
      const f = low * (high / low) ** ((i + this.rnd(0, 0.9)) / n);
      return { f, tau: tau * (low / f) ** 0.62 * this.rnd(0.6, 1.3), a: this.rnd(0.35, 1) * (low / f) ** 0.3 };
    });
  }
  /** The thud of something heavy: its pitch drops as the blow spreads. */
  thud(at: number, from: number, to: number, tau: number, amp: number) {
    let ph = 0;
    this.add(at, tau * 6, 0, (t) => {
      ph += (2 * Math.PI * (to + (from - to) * Math.exp(-t / 0.045))) / this.sr;
      return Math.tanh(2.2 * Math.sin(ph)) * Math.min(1, t / 0.002) * Math.exp(-t / tau) * amp; // squared off: its overtones carry on small speakers
    });
  }
  /** Breaking up: a crowd of grains, thick at first and thinning out. */
  crunch(at: number, n: number, spread: number, amp: number, metal: number) {
    for (let i = 0; i < n; i++) {
      const d = -Math.log(1 - this.rnd(0, 0.985)) * spread, near = Math.exp(-d / (spread * 2.2)), pan = this.rnd(-0.8, 0.8), big = this.rnd() ** 3;
      const a = amp * near * (0.25 + big);
      if (this.rnd() < metal) this.ring(at + d, this.plate(this.rnd(260, 1500) * (1.2 - 0.7 * big), this.rnd(4000, 9000), 7, 0.012 + 0.09 * big), a * 0.32, pan);
      this.grain(at + d, 260 + 4200 * this.rnd() ** 2 * (1 - 0.6 * big), this.rnd(0.6, 1.8), 0.003 + 0.03 * big, a, pan);
    }
  }
}

/** The asteroid going through the station's ring. */
export function strikeCrash(sr: number): Stereo {
  const m = new Mix(sr, 9.5, 11);
  // the blow: a crack, then three hits as rock meets plate, frame and spoke
  m.add(0, 0.05, 0, (t) => m.rnd(-1, 1) * Math.exp(-t / 0.006) * 2.4);
  m.thud(0.002, 190, 41, 0.5, 1.5);
  m.thud(0.085, 150, 52, 0.3, 0.8);
  m.thud(0.21, 120, 35, 0.6, 0.9);
  for (const [at, a] of [[0, 1], [0.085, 0.6], [0.21, 0.7], [0.47, 0.35]]) m.grain(at, 420, 0.5, 0.07, 3.2 * a, 0);
  // rumble of the mass grinding through
  const deep = m.band(85, 0.7);
  m.add(0, 5, 0, (t) => deep(m.rnd(-1, 1), 60 + 120 * Math.exp(-t / 0.4)) * 4 * Math.min(1, t / 0.01) * (Math.exp(-t / 0.45) + 0.22 * Math.exp(-t / 1.7)));
  // rock and hull breaking up
  m.crunch(0.004, 420, 0.16, 1, 0.35);
  m.crunch(0.2, 460, 0.42, 0.85, 0.5);
  // plate tearing, in three pulls
  m.tear(0.1, 0.75, (k) => 95 + 130 * k, (k) => Math.sin(Math.PI * k) ** 0.6 * 1.1, m.plate(240, 5200, 16, 0.03), -0.35, 0.1, 0.3);
  m.tear(0.55, 1.1, (k) => 210 - 120 * k, (k) => (1 - k) ** 0.8 * Math.min(1, k * 12) * 0.75, m.plate(410, 6800, 16, 0.024), 0.4, 0.13, 0.21);
  m.tear(1.35, 0.9, (k) => 60 + 70 * k * k, (k) => Math.sin(Math.PI * k) * 0.6, m.plate(170, 3600, 14, 0.04), -0.1, 0.08, 0.12);
  // the hull rings
  m.ring(0.002, m.plate(58, 1900, 46, 1.5), 0.17, -0.2);
  m.ring(0.085, m.plate(73, 2600, 40, 1.1), 0.12, 0.3);
  m.ring(0.21, m.plate(47, 1100, 30, 1.9), 0.13, 0);
  // air rushing out of the torn end
  const air = m.band(2100, 0.5), air2 = m.band(900, 0.8);
  m.add(0.12, 9, 0.25, (t) => {
    const x = m.rnd(-1, 1);
    return (air(x, 1700 + 900 * Math.exp(-t / 1.2)) + air2(x) * 0.6) * Math.min(1, t / 0.08) * Math.exp(-t / 2.1) * (0.8 + 0.2 * Math.sin(t * 31 + 2 * Math.sin(t * 7))) * 0.2;
  });
  // wreckage knocking along the hull, fewer and further between
  for (let i = 0, at = 0.75; i < 34; i++) {
    at += m.rnd(0.03, 0.16) * (1 + i * 0.09);
    const a = 0.34 * Math.exp(-at / 2.4) * m.rnd(0.3, 1.2), pan = m.rnd(-0.9, 0.9), low = m.rnd(110, 620);
    m.ring(at, m.plate(low, low * 14, 11, m.rnd(0.06, 0.28)), a, pan);
    m.grain(at, low * 4, 0.7, 0.008, a * 2, pan);
  }
  // the ring strains as it takes up the spin
  m.tear(2.1, 3.1, (k) => 17 + 16 * Math.sin(k * 5), (k) => Math.sin(Math.PI * k) ** 1.5 * 1.7, m.plate(62, 900, 16, 0.16), 0.15, 0.012, 0.075);
  m.tear(4.6, 3.2, (k) => 24 - 11 * k, (k) => Math.sin(Math.PI * k) ** 1.5 * 1.1, m.plate(54, 700, 14, 0.18), -0.25, 0.01, 0.05);
  m.room(0.34, 2.6);
  return m.finish(0.62, 0.95);
}

/** The lander knocking against something. Three of these, so it never sounds the same twice running. */
export function bumpCrash(sr: number, take: number): Stereo {
  const m = new Mix(sr, 1.9, 40 + take);
  m.add(0, 0.03, 0, (t) => m.rnd(-1, 1) * Math.exp(-t / 0.004) * 1.5);
  m.thud(0.001, 170, 58 + take * 5, 0.13, 1.2);
  m.grain(0, 380, 0.5, 0.045, 2.6, 0);
  m.crunch(0.002, 46, 0.045, 0.5, 0.45);
  m.ring(0.001, m.plate(88 + take * 9, 3400, 34, 0.42), 0.15, 0);
  m.tear(0.05, 0.26 + 0.07 * take, (k) => 170 - 90 * k, (k) => (1 - k) * 0.4, m.plate(330, 4600, 12, 0.02), take * 0.3 - 0.3, 0.16, 0.09); // a short scrape
  for (let i = 0; i < 5; i++) m.ring(0.16 + i * 0.1 + m.rnd(0, 0.08), m.plate(m.rnd(300, 700), 6000, 7, 0.07), 0.07 * m.rnd(0.4, 1), m.rnd(-0.6, 0.6)); // things rattling inside
  m.room(0.16, 0.7);
  return m.finish(0.75, 0.9);
}
