// What every page shares for putting things on screen.
export const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Wash the whole stage towards a colour (to = 1) or back out of it (to = 0). */
export function wash(color: string, to: number, ms: number): Promise<void> {
  const fade = $("fade"), from = getComputedStyle(fade).opacity;
  fade.getAnimations().forEach((a) => a.cancel());
  if (to > 0) fade.style.background = color;
  fade.style.opacity = from;
  return fade
    .animate([{ opacity: from }, { opacity: to }], { duration: reducedMotion ? 0 : ms, easing: "ease-in-out", fill: "forwards" })
    .finished.then(() => void (fade.style.opacity = String(to)), () => {}); // a newer wash took over
}

/** Title card: a place's name in the opening's lettering while the camera flies in. It clears itself away. */
let cardTimer = 0;
export function card(name: string, sub: string) {
  const el = $("card"), mid = (name.length - 1) / 2;
  clearTimeout(cardTimer);
  el.textContent = "";
  if (reducedMotion || !name) return;
  el.innerHTML = `<p class="opening__word" style="--n:${name.length}">${[...name].map((c, i) => `<i style="--i:${i - mid}">${c === " " ? "&nbsp;" : esc(c)}</i>`).join("")}</p><p class="opening__line">${esc(sub)}</p>`;
  cardTimer = window.setTimeout(() => (el.textContent = ""), 3800);
}
