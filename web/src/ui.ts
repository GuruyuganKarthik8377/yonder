// Small helpers for building pages.
type Child = Node | string | false | null | undefined;
type Props = Record<string, unknown>;

/** h("button.primary", { onclick }, "Go"): an element. Text is never parsed as
 *  HTML, so nothing a player types can become markup. */
export function h<K extends keyof HTMLElementTagNameMap = "div">(what: K | `${K}.${string}`, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const [tag, ...classes] = what.split(".");
  const el = document.createElement(tag) as HTMLElementTagNameMap[K];
  if (classes.length) el.className = classes.join(" ");
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (k in el) (el as any)[k] = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  el.append(...children.filter((c): c is Node | string => !!c || c === ""));
  return el;
}

/** An open dialog sits in the browser's top layer, over any z-index: the cursor joins it there as a popover, put back on top each time. */
export function raiseCursor() {
  const c = document.getElementById("cursor")!;
  if (!c.popover || !c.showPopover) return;
  if (c.matches(":popover-open")) c.hidePopover();
  c.showPopover();
}

/** GABCD…WXYZ */
export const short = (address: string) => (address.length > 12 ? `${address.slice(0, 5)}…${address.slice(-4)}` : address);

/** After this long without an answer, say why nothing seems to happen. Nine
 *  seconds is ordinary for a few steps that each wait for a ledger, and it is
 *  just as often the room's Wi-Fi, so neither message says whose fault it is. */
export const PATIENCE = 9000;
const LONG = 3 * PATIENCE;
export const WAITING = "Still going. Stellar closes a ledger about every five seconds, and each step waits for one.";
export const LATE = "This is taking longer than usual. It's still going, so keep the page open.";

/** Set while a wallet waits for its owner: nothing is slow then. */
export const patient = { with: 0 };
/** Gives `tell` something to say when a wait gets long, and again if it goes on, unless it is stopped first. */
export function whenSlow(tell: (words: string) => void): () => void {
  let waited = 0, timer = setTimeout(function look() {
    if (!patient.with) waited += PATIENCE;
    if (!patient.with && (waited === PATIENCE || waited === LONG)) tell(waited === LONG ? LATE : WAITING);
    if (waited < LONG) timer = setTimeout(look, PATIENCE);
  }, PATIENCE);
  return () => clearTimeout(timer);
}

/** Runs a button's work once at a time, showing what is happening. The buttons
 *  beside it wait too: none of them makes sense halfway. */
export async function busy(button: HTMLButtonElement, doing: string, work: (say: (doing: string) => void) => Promise<void>, failed: (why: unknown) => void) {
  const label = button.textContent!;
  const beside = [...(button.closest(".row")?.querySelectorAll("button") ?? [])].filter((b) => b !== button && !b.disabled);
  for (const b of [button, ...beside]) b.disabled = true;
  button.classList.add("busy");
  button.textContent = doing;
  const slow = h("p.slow", { role: "status" }), stop = whenSlow((words) => ((slow.textContent = words), (button.closest(".row") ?? button).after(slow)));
  try {
    await work((s) => (button.textContent = s));
  } catch (e) {
    failed(e);
  } finally {
    stop();
    slow.remove();
    for (const b of [button, ...beside]) b.disabled = false;
    button.classList.remove("busy");
    button.textContent = label;
  }
}

/** 754 -> "12:34" */
export const clockText = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds)), pad = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
};

/** 40 -> "40 seconds", 600 -> "10 minutes" */
export const spell = (seconds: number) => (seconds < 100 ? plural(Math.round(seconds), "second") : seconds < 5940 ? plural(Math.round(seconds / 60), "minute") : plural(Math.round(seconds / 3600), "hour"));

/** 1798416000 -> "28 Dec 2026", in UTC like the certificates. */
export const dayText = (at: number) => new Date(at * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export const xlm = (stroops: bigint) => `${Number(stroops) / 1e7} XLM`;
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const nth = (n: number) => n + (["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th");
export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
