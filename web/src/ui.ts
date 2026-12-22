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

/** Runs a button's work once at a time, showing what is happening. */
export async function busy(button: HTMLButtonElement, doing: string, work: (say: (doing: string) => void) => Promise<void>, failed: (why: unknown) => void) {
  const label = button.textContent!;
  button.disabled = true;
  button.classList.add("busy");
  button.textContent = doing;
  try {
    await work((s) => (button.textContent = s));
  } catch (e) {
    failed(e);
  } finally {
    button.disabled = false;
    button.classList.remove("busy");
    button.textContent = label;
  }
}

/** 754 -> "12:34" */
export const clockText = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds)), pad = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
};

export const xlm = (stroops: bigint) => `${Number(stroops) / 1e7} XLM`;
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const nth = (n: number) => n + (["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th");
export const now = () => Date.now() / 1000;
export const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
