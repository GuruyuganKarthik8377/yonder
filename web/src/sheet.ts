// The sheet of words over the stars, shared by the hunt and the Daily Star: along
// the bottom of a phone, or down the left of a wider screen.
import { factsOf } from "yonder-kit/clue";
import type { Galaxy, System } from "yonder-kit/galaxy";
import { tick as click } from "./audio.ts";
import type { Chain, Receipt } from "./chain.ts";
import { spot } from "./chain.ts";
import { dressed } from "./certificate.ts";
import { floating } from "./floating.ts";
import type { Helm } from "./helm.ts";
import type { Hand } from "./pieces.ts";
import { reducedMotion, sleep } from "./show.ts";
import { h, plural } from "./ui.ts";

export class Sheet {
  readonly el = h("section.sheet", { ariaLive: "polite", hidden: true });
  #helm: Helm;

  constructor(helm: Helm) {
    this.#helm = helm;
    new ResizeObserver(() => this.#fit()).observe(this.el);
    addEventListener("resize", () => this.#fit());
  }

  /** Keeps the picture clear of the sheet. */
  #fit() {
    const { el } = this, { sea, stage } = this.#helm;
    const phone = innerWidth <= 760, away = el.hidden || el.inert, tall = away ? 0 : el.offsetHeight;
    stage.setFloor(phone ? tall : 0);
    const side = phone || away ? 0 : el.offsetLeft + el.offsetWidth;
    sea.inset(phone ? tall : 0, side);
    stage.setPanel(side);
  }

  /** Slides it out of the way, or back. */
  away(on: boolean) {
    this.el.inert = on;
    this.#fit();
  }

  /** Clears the screen for something worth seeing, until it is over or they touch it. */
  async clear(sec: number) {
    if (reducedMotion) return this.away(false);
    this.away(true);
    let touched = () => {};
    const touch = new Promise<void>((r) => (touched = r));
    await sleep(600); // the tap that began it doesn't end it
    addEventListener("pointerdown", touched);
    addEventListener("keydown", touched);
    await Promise.race([sleep(sec * 1000 - 600), touch]);
    removeEventListener("pointerdown", touched);
    removeEventListener("keydown", touched);
    this.away(false);
  }
}

/** How much of a shared clue somebody has: a star for each piece, lit once it is seen. */
export const progress = ({ pieces, have }: Hand) =>
  h("p.pieces", {}, ...pieces.map((p) => h(p === null ? "i" : "i.lit")), h("span", {}, have === pieces.length ? "You have the whole clue" : `${have} of ${pieces.length} pieces of the clue`));

export const button = (label: string, props: Record<string, unknown>) => h("button.contact-button", props, label);
export const link = (label: string, onclick: () => void) => h("button.log__link", { onclick: () => (click(), onclick()) }, label);

/** Copies a link, and says so on the button that asked. */
export async function copyLink(from: HTMLElement, url: string, ask = "Copy this link:", done = "Link copied") {
  try {
    await navigator.clipboard.writeText(url);
    from.textContent = done;
  } catch {
    prompt(ask, url); // the browser refused the clipboard
  }
}

/** Proof that something is on Stellar. */
export const written = (chain: Chain, receipt: Receipt) =>
  h("p.receipt", {}, `Written to Stellar in ${receipt.seconds.toFixed(1)} seconds. `, chain.link(receipt) && h("a", { href: chain.link(receipt), target: "_blank", rel: "noopener" }, "See it"));

/** A star's name and what can be said about it. */
export function about(s: System) {
  const f = factsOf(s);
  return h("div.star", {}, h("h3", {}, h("i", { style: `background:${s.star.color}` }), s.name, h("span", { className: `rarity ${s.star.rarity.toLowerCase()}` }, s.star.rarity)),
    h("p", {}, [`${s.star.spectral} ${s.star.kind}`, plural(f.worlds, "world"), f.living && `life on ${f.living}`, f.ringed && `rings on ${f.ringed}`, f.comet && "comet", f.belt && "asteroid belt"].filter(Boolean).join(" · ")));
}

/** A claimed star's certificate. Fetched once, and kept while the sheet is redrawn around it. */
export class Certificate {
  #chain: Chain;
  #el = h("div.certificate");
  #shown = "";

  constructor(chain: Chain) {
    this.#chain = chain;
  }

  /** Has it drawn afresh next time. */
  forget() {
    this.#shown = "";
  }

  of(s: System, mine = true): HTMLElement {
    if (this.#shown === spot(s)) return this.#el;
    this.#shown = spot(s);
    this.#el.replaceChildren(h("p.small", {}, `${mine ? "Your certificate, drawn" : "Its certificate, drawn"} by the contract. It can never be sold or moved.`));
    void this.#chain.certificate(s).then((src) => src && dressed(src)).then((src) => src && this.#el.prepend(floating(src, `Certificate of discovery for ${s.name}`, s.star.color)), () => (this.#shown = ""));
    return this.#el;
  }
}

const COLOURS = ["Blue giant", "Blue-white", "White", "Yellow-white", "Yellow dwarf", "Orange dwarf", "Red dwarf"];
/** The colours of stars from hottest to coolest: to choose one, or only to show
 *  which are still possible. */
export function colours(galaxy: Galaxy, { possible, missing = "ruled out", chosen, pick }: { possible?: Set<number>; missing?: string; chosen?: number; pick?: (cls: number) => void }) {
  const dots = COLOURS.map((name, cls) => {
    const out = possible && !possible.has(cls), color = galaxy.colors[cls];
    const props = { title: name, ariaLabel: out ? `${name}, ${missing}` : name, className: `dot${out ? " out" : ""}${chosen === cls ? " on" : ""}`, style: `--dot:${color}` };
    return pick ? h("button", { ...props, ariaPressed: String(chosen === cls), onclick: () => pick(cls) }) : h("span", { ...props, role: "img" });
  });
  return h("div.colours", {}, h("div", {}, ...dots), h("p.small", {}, h("span", {}, "Hottest"), chosen !== undefined && h("b", {}, COLOURS[chosen]), h("span", {}, "Coolest")));
}
