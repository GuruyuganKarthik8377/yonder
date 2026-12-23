// What a phone or a projector can do for the game. Each of these is a bonus:
// where a browser lacks it, nothing happens and nothing is missed.
import { tick as click } from "./audio.ts";
import type { Stage } from "./scene.ts";
import { reducedMotion } from "./show.ts";
import { h } from "./ui.ts";

/** Taps the hand: milliseconds on, off, on. */
export const buzz = (...pattern: number[]) => void navigator.vibrate?.(pattern);

/** Keeps the screen lit while this page is open. The browser lets go when the
 *  page is hidden, so it is asked again on the way back. */
export function stayAwake() {
  const ask = () => document.hidden || void navigator.wakeLock?.request("screen").catch(() => {}); // refused on a low battery
  document.addEventListener("visibilitychange", ask);
  ask();
}

/** For a projector: a button, and the F key. Null where a page cannot fill the screen. */
export function fullScreen(): HTMLElement | null {
  if (!document.fullscreenEnabled) return null;
  const turn = () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  const button = h("button.log__link.fill", { onclick: () => (click(), turn()) }, "Full screen (F)");
  addEventListener("keydown", (e) => e.key.toLowerCase() === "f" && !e.metaKey && !e.ctrlKey && !e.altKey && turn());
  document.addEventListener("fullscreenchange", () => (button.hidden = !!document.fullscreenElement));
  return button;
}

/** iPhones ask their owner first, and only after a tap. */
type Asking = { requestPermission?: () => Promise<"granted" | "denied"> };
const asking = () => (globalThis.DeviceOrientationEvent as unknown as Asking | undefined)?.requestPermission;
export const tiltNeedsAsking = () => !reducedMotion && matchMedia("(pointer: coarse)").matches && !!asking();
export async function askToTilt(stage: Stage): Promise<boolean> {
  const yes = (await (globalThis.DeviceOrientationEvent as unknown as Asking).requestPermission!().catch(() => "denied")) === "granted";
  if (yes) follow(stage);
  return yes;
}

/** Tilting a phone looks round a star. */
export function tilt(stage: Stage) {
  if (!reducedMotion && matchMedia("(pointer: coarse)").matches && !asking()) follow(stage);
}

/** How a phone's lean, in degrees, moves the view: from -1 to 1 each way. `rest`
 *  is how it is being held, and drifts towards wherever it settles. */
export function lean(beta: number, gamma: number, turned: number, rest: { x: number; y: number }) {
  const [x, y] = turned === 90 ? [beta, -gamma] : turned === 270 || turned === -90 ? [-beta, gamma] : [gamma, beta];
  if (Number.isNaN(rest.x) || Math.abs(x - rest.x) > 60 || Math.abs(y - rest.y) > 60) (rest.x = x), (rest.y = y); // just picked up, or turned over
  rest.x += (x - rest.x) * 0.006;
  rest.y += (y - rest.y) * 0.006;
  const most = (v: number) => Math.max(-1, Math.min(1, v / 28));
  return { x: most(x - rest.x), y: most(y - rest.y) };
}

function follow(stage: Stage) {
  const rest = { x: NaN, y: NaN };
  addEventListener("deviceorientation", (e) => {
    if (e.beta === null || e.gamma === null) return; // no sensor
    stage.leanTo = lean(e.beta, e.gamma, screen.orientation?.angle ?? 0, rest);
  });
}
