// A pilot's sky: every star they have claimed, joined in the order they claimed
// them. The contract keeps the thread: each claim names the one before it.
import type { System } from "yonder-kit/galaxy";
import { tick as click } from "./audio.ts";
import type { Claimed } from "./chain.ts";
import { spot } from "./chain.ts";
import { arrange } from "./crew.ts";
import { dedication } from "./dedicate.ts";
import type { Helm } from "./helm.ts";
import { pageUrl } from "./live.ts";
import { guest, hasGuest } from "./session.ts";
import { about, button, Certificate, colours, link, Sheet } from "./sheet.ts";
import { wash } from "./show.ts";
import { h, plural } from "./ui.ts";

interface Mine extends Claimed {
  star: System;
  /** The same star, where it is drawn. */
  drawn: System;
  aligned: number;
}

export async function sky(root: HTMLElement, helm: Helm, address: string) {
  const { chain, galaxy, stage } = helm, me = hasGuest() ? guest().publicKey() : "", own = !address || address === me;
  const read = async (): Promise<Mine[]> => {
    const claims = (address || me ? await chain.sky(address || me) : []).filter((c) => galaxy.systemAt(c.x, c.y)), at = arrange(claims);
    return claims.map((c, i) => {
      const star = galaxy.systemAt(c.x, c.y)!;
      return { ...c, star, drawn: { ...star, ...at[i] }, aligned: c.ledger ? galaxy.alignment(c, c.ledger) : 0 };
    });
  };
  let stars = await read(); // newest first
  helm.chart({ centre: { x: 0, y: 0 }, stars: stars.map((s) => s.drawn), around: [], flat: true });
  const { sea } = helm;

  const page = new Sheet(helm), sheet = page.el, certificate = new Certificate(chain);
  root.replaceChildren(h("div.hunt__bar", {}, h("span", {}, own ? "Your sky" : `The sky of ${short(address)}`), h("span", {}, stars.length ? plural(stars.length, "star") : "")), sheet);
  let open: Mine | null = null, dedicating = false;

  const marks = (s: Mine) => [s.aligned > 0 && `${s.aligned} planets in line`, s.dedicatedTo && `for ${s.dedicatedTo}`, s.beacon && s.beacon.brightness < 0.6 && "beacon fading"].filter(Boolean).join(" · ");

  function all() {
    const classes = new Set(stars.map((s) => s.star.star.cls)), points = stars.reduce((n, s) => n + s.points, 0), lined = stars.filter((s) => s.aligned).length;
    const share = link("Copy a link to this sky", () => void copy(share, pageUrl(`sky/${address || me}`)));
    return [
      h("h2", {}, own ? `${plural(stars.length, "star")}, yours for good` : plural(stars.length, "star")),
      h("p", {}, [plural(points, "point"), lined && `${lined} claimed in an alignment`, `joined in the order ${own ? "you" : "they"} claimed them`].filter(Boolean).join(" · ")),
      h("p.count", {}, h("strong", {}, `${classes.size} of 7 colours`), classes.size === 7 ? "The whole set." : own && "Collect the rest."),
      colours(galaxy, { possible: classes, missing: "not yet" }),
      h("ul.mystars", {}, ...stars.map((s) => h("li", {}, h("button", { onclick: () => pick(s) },
        h("i", { style: `background:${s.star.star.color}` }), h("b", {}, s.star.name), h("span", {}, marks(s) || `${s.star.star.spectral} ${s.star.star.kind}`))))),
      h("div.row", {}, share, h("a", { href: "#" }, "Explore Yonder")),
    ];
  }
  function one(s: Mine) {
    if (dedicating) return [
      h("h2", {}, `Dedicate ${s.star.name}`),
      dedication(chain, s.star, (to) => {
        s.dedicatedTo = to;
        dedicating = false;
        certificate.forget();
        draw();
      }),
      link("Not now", () => ((dedicating = false), draw())),
    ];
    const share = link("Copy a link", () => void copy(share, `${location.origin}${location.pathname}#cert=${spot(s.star)}`));
    return [
      about(s.star),
      h("p", {}, `Claimed in ledger ${s.ledger.toLocaleString("en-US")}${s.aligned ? `, as ${s.aligned} planets stood in line` : ""}.${s.dedicatedTo ? ` Dedicated to ${s.dedicatedTo}.` : ""}`),
      certificate.of(s.star, own),
      h("div.row", {}, button("All the stars", { onclick: () => (click(), (open = null), draw()) }), own && !s.dedicatedTo && link("Dedicate it", () => ((dedicating = true), draw(), sheet.querySelector("input")!.focus())), share, h("a", { href: `#${spot(s.star)}` }, "Fly there")),
    ];
  }
  const none = () => [
    h("h2", {}, own ? "Your sky is empty, for now" : "This sky is empty, for now"),
    h("p", {}, "Claim a star and it appears here. Each new one is joined to the last, until they make a constellation nobody else has."),
    h("div.row", {}, h("a.contact-button", { href: "#/daily" }, "Play the Daily Star"), h("a", { href: "#" }, "Explore Yonder")),
  ];

  async function copy(from: HTMLElement, url: string) {
    try {
      await navigator.clipboard.writeText(url);
      from.textContent = "Link copied";
    } catch {
      prompt("Copy this link:", url); // the browser refused the clipboard
    }
  }

  function pick(s: Mine) {
    click();
    open = s;
    dedicating = false;
    draw();
  }
  function draw() {
    const parts: unknown[] = open ? one(open) : stars.length ? all() : none();
    sheet.replaceChildren(...parts.filter((p): p is HTMLElement => p instanceof HTMLElement));
    sheet.scrollTop = 0;
    sheet.dataset.stage = open ? "star" : "sky";
    sea.tag((open ? [open] : stars.slice(0, 24)).map((s) => ({ star: s.drawn, el: h("span", { className: `name ${open ? "aim" : ""}` }, h("b", {}, s.star.name)) })));
    if (open) sea.fly(open.drawn, 60);
    else sea.frame(stars.map((s) => s.drawn), 1.45);
  }
  sea.onpick = (s) => pick(stars.find((m) => m.drawn === s)!);

  helm.leaveTitle();
  stage.showSea();
  if (stars.length) sea.light(stars.map((s) => s.drawn));
  const thread = stars.map((s) => s.drawn).reverse();
  sea.join(thread.slice(1).map((s, i) => [thread[i], s]));
  void wash("", 0, 900);
  sheet.hidden = false;
  draw();
}

export const short = (address: string) => `${address.slice(0, 5)}…${address.slice(-4)}`;
