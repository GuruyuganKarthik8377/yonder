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

/** After this long without an answer, say why nothing seems to happen. */
export const PATIENCE = 9000;
export const SLOW = "Stellar is slow right now. This is still going, so keep the page open.";

/** Runs a button's work once at a time, showing what is happening. The buttons
 *  beside it wait too: none of them makes sense halfway. */
export async function busy(button: HTMLButtonElement, doing: string, work: (say: (doing: string) => void) => Promise<void>, failed: (why: unknown) => void) {
  const label = button.textContent!;
  const beside = [...(button.closest(".row")?.querySelectorAll("button") ?? [])].filter((b) => b !== button && !b.disabled);
  for (const b of [button, ...beside]) b.disabled = true;
  button.classList.add("busy");
  button.textContent = doing;
  const slow = h("p.slow", { role: "status" }, SLOW), timer = setTimeout(() => (button.closest(".row") ?? button).after(slow), PATIENCE);
  try {
    await work((s) => (button.textContent = s));
  } catch (e) {
    failed(e);
  } finally {
    clearTimeout(timer);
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
