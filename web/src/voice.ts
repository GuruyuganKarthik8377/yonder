// Narrator: recorded lines (public/voice/, see scripts/record.mjs), with each subtitle revealed in step with the audio.
// With sound off, or if a recording is missing, the line types out silently at reading speed.
import { duck, isMuted } from "./audio.ts";
import { shipClip, type Line } from "./narration.ts";

const GAP = 260; // ms between two sentences of one line
const load = (clip: string) => Object.assign(new Audio(`${import.meta.env.BASE_URL}voice/${clip}.mp3`), { preload: "auto" });

export type WordFn = (text: string, upto: number) => void;

let generation = 0;
let timer = 0;
let playing: HTMLAudioElement | null = null;
let finish: (() => void) | null = null; // ends the line being spoken, with all of it shown
let quiet = false;
const waiting = new Set<() => void>(); // speak() promises still open; hush() settles them

/** Stop everything queued or speaking. */
export function hush() {
  generation++;
  clearTimeout(timer);
  playing?.pause();
  playing = null;
  finish = null;
  stopShip();
  waiting.forEach((r) => r());
  waiting.clear();
}

/** Speak one line; resolves when it ends (or is cancelled). onWord reports how many chars are revealed. */
export function speak({ text, clips }: Pick<Line, "clips" | "text">, onWord: WordFn): Promise<void> {
  const gen = generation;
  return new Promise((res) => {
    const resolve = () => (waiting.delete(res), res());
    waiting.add(res);
    const done = () => {
      if (gen !== generation) return resolve(); // cut off: the timer now belongs to the line that came after
      clearTimeout(timer);
      playing?.pause();
      playing = finish = null;
      duck(false);
      onWord(text, text.length);
      resolve();
    };
    const typeOut = () => {
      // no recording: a terminal typing the line out, then a beat to read it
      let i = 0;
      const step = () => {
        if (gen !== generation) return resolve();
        i = Math.min(text.length, i + 2);
        onWord(text, i);
        timer = window.setTimeout(i >= text.length ? done : step, i >= text.length ? 290 + text.length * 16 : 17);
      };
      step();
    };
    finish = done;
    if (!clips.length || isMuted() || quiet) return typeOut();

    const audio = clips.map(load), total = clips.join("").length;
    let shown = 0; // the share of the line the sentences before this one took
    const play = (i: number) => {
      const a = audio[i], share = clips[i].length / total;
      const mine = () => gen === generation && playing === a;
      playing = a;
      const reveal = () => {
        if (!mine()) return;
        const upto = Math.floor((shown + (a.duration ? a.currentTime / a.duration : 0) * share) * text.length);
        const end = text.indexOf(" ", upto); // whole words only
        onWord(text, end < 0 ? text.length : end);
        timer = window.setTimeout(reveal, 60);
      };
      a.onended = () => {
        if (!mine()) return;
        clearTimeout(timer);
        shown += share;
        if (i + 1 < audio.length) timer = window.setTimeout(play, GAP, i + 1);
        else done();
      };
      const silent = () => void (mine() && ((playing = null), duck(false), i ? done() : typeOut())); // a missing file reports twice; type it once
      a.onerror = silent;
      a.play().then(() => mine() && (duck(true), reveal()), silent); // blocked autoplay: subtitles only
    };
    play(0);
  });
}

/** Read a line whose words are already on screen. False if it can't be heard: muted, or the browser allows no sound before
 *  the first click. Otherwise true, once it is over or hush() cuts it off. */
export async function readOut({ clips }: Line): Promise<boolean> {
  const gen = generation, a = load(clips[0]);
  if (isMuted() || !(await a.play().then(() => true, () => false))) return false;
  if (gen !== generation) return a.pause(), true;
  playing = a;
  duck(true);
  await new Promise((over) => (a.onpause = over)); // the end of a recording pauses it too
  if (playing === a) (playing = null), duck(false);
  return true;
}

/** At the controls only the ship speaks: the log finishes silently, out of sight. */
export function atControls(on: boolean) {
  quiet = on;
  if (on) finish?.();
  else stopShip();
}

let queue: HTMLAudioElement[] = [];
let last = "", lastAt = 0;
function stopShip() {
  queue[0]?.pause();
  queue = [];
  duck(false);
}
function next() {
  const a = queue[0];
  if (!a) return duck(false);
  const on = () => queue[0] === a && (queue.shift(), next());
  a.onended = () => setTimeout(on, GAP);
  duck(true);
  a.play().catch(on);
}
/** The ship speaks: the newest message cuts off the one before. */
export function shipSay(said: string) {
  const now = performance.now();
  if (isMuted() || (said === last && now - lastAt < 8000)) return; // a note that keeps coming back is spoken once
  (last = said), (lastAt = now);
  stopShip();
  queue = [load(shipClip(said))];
  next();
}
/** After what the ship is saying: the planet you landed on speaks for itself. */
export function shipThen(lines: Line[]) {
  if (isMuted()) return;
  const idle = !queue.length;
  queue.push(...lines.flatMap((l) => l.clips).map(load));
  if (idle) next();
}
