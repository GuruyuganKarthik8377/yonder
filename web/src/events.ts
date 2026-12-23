// The map of events: every hunt its host chose to show, each drawn as the
// constellation its players made.
import type { System } from "yonder-kit/galaxy";
import { patchFor } from "yonder-kit/clue";
import { tick as click } from "./audio.ts";
import type { Gathering } from "./chain.ts";
import { spot } from "./chain.ts";
import { now } from "./clock.ts";
import { atlas, drawing, finders, settlers } from "./crew.ts";
import type { Line } from "./crew.ts";
import type { Helm } from "./helm.ts";
import { pageUrl } from "./live.ts";
import { button, copyLink, link, Sheet } from "./sheet.ts";
import { wash } from "./show.ts";
import { dayText, h, plural } from "./ui.ts";

interface Shown extends Gathering {
  /** Its stars, where they are drawn, and who claimed each. */
  stars: System[];
  names: string[];
  /** Between people who met, and between the rest. */
  bright: Line[];
  faint: Line[];
}

export async function events(root: HTMLElement, helm: Helm) {
  const { chain, galaxy, stage } = helm;
  const read = async (): Promise<Shown[]> => {
    const all = await chain.gatherings();
    const found = (await Promise.all(all.map(async (g) => {
      const centre = await patchFor(g.hunt.organiser, g.hunt.title);
      return { ...g, settlers: settlers(g.crew, centre), ...drawing(g.crew, centre) };
    }))).filter((g) => g.settlers.length);
    const at = atlas(found.map((g) => g.settlers.map((p) => p.home)));
    return found.map(({ settlers, bright, faint, ...g }, i) => {
      const stars = settlers.map(({ home }, j) => ({ ...galaxy.systemAt(home.x, home.y)!, ...at[i][j] })), drawn = new Map(settlers.map((p, j) => [spot(p.home), stars[j]]));
      const moved = (lines: Line[]) => lines.map(([a, b]): Line => [drawn.get(spot(a))!, drawn.get(spot(b))!]);
      return { ...g, names: settlers.map((p) => p.nickname), stars, bright: moved(bright), faint: moved(faint) };
    });
  };
  const all = await read(), whose = new Map(all.flatMap((e) => e.stars.map((s) => [s, e])));
  helm.chart({ centre: { x: 0, y: 0 }, stars: all.flatMap((e) => e.stars), around: [], flat: true });
  const { sea } = helm, page = new Sheet(helm), sheet = page.el;
  const people = new Set(all.flatMap((e) => e.crew.map((p) => p.address))).size, stars = all.reduce((n, e) => n + e.stars.length, 0);
  root.replaceChildren(h("div.hunt__bar", {}, h("span", {}, "Map of events"), h("span", {}, all.length ? plural(all.length, "event") : "")), sheet);
  let open: Shown | null = null;
  const running = (e: Shown) => now() < e.hunt.endsAt;
  const share = link("Copy a link to this map", () => void copyLink(share, pageUrl("events")));

  const list = () => [
    h("h2", {}, "Every event leaves a constellation"),
    h("p", {}, `${plural(all.length, "event")}, ${plural(people, "account")} and ${plural(stars, "claimed star")} so far. Each shape is real: those stars stand that way in the galaxy. Only the space between events is drawn in.`),
    h("ul.mystars", {}, ...all.map((e) => h("li", {}, h("button", { onclick: () => pick(e) }, h("b", {}, e.hunt.title), h("span", {}, running(e) ? "Running now" : `${dayText(e.hunt.startedAt)} · ${plural(e.stars.length, "star")}`))))),
    h("div.row", {}, h("a.contact-button", { href: "#/organise" }, "Add yours"), share, h("a", { href: "#" }, "Explore Yonder")),
  ];
  const one = (e: Shown) => {
    const winners = finders(e.crew);
    return [
      h("p.moment", {}, running(e) ? "Running now" : dayText(e.hunt.startedAt)), h("h2", {}, e.hunt.title),
      h("p", {}, `A constellation of ${plural(e.stars.length, "star")} by ${plural(e.crew.length, "explorer")}. ${winners.length ? `Found by ${winners.map((p) => p.nickname).join(", ")}.` : running(e) ? "The hidden star is still out there." : "Nobody found the hidden star."}`),
      h("div.row", {}, h("a.contact-button", { href: `#/report/${e.hunt.id}` }, "Read the report"), button("All events", { onclick: () => (click(), (open = null), draw()) })),
    ];
  };
  const none = () => [
    h("h2", {}, "No events on the map yet"),
    h("p", {}, "Host a star hunt for your club or workshop. The stars your group claims are joined into a constellation, and it stays here under your event's name."),
    h("div.row", {}, h("a.contact-button", { href: "#/organise" }, "Host the first one"), h("a", { href: "#" }, "Explore Yonder")),
  ];
  function pick(e: Shown) {
    click();
    open = e;
    draw();
  }
  function draw() {
    sheet.replaceChildren(...(open ? one(open) : all.length ? list() : none()));
    sheet.scrollTop = 0;
    const label = (e: Shown) => ({ star: e.stars.reduce((a, b) => (b.y < a.y ? b : a)), el: h("span.name.event", { className: `name event${running(e) ? " me" : ""}` }, h("b", {}, e.hunt.title)) });
    sea.light(open ? open.stars : whose.keys());
    sea.tag(open ? open.stars.map((star, i) => ({ star, el: h("span.name", {}, h("b", {}, open!.names[i])) })) : all.map(label));
    sea.frame(open ? open.stars : all.flatMap((e) => e.stars), open ? 1.9 : 1.5);
  }
  sea.onpick = (s) => pick(whose.get(s)!);

  helm.leaveTitle();
  stage.showSea();
  sea.join(all.flatMap((e) => e.bright), all.flatMap((e) => e.faint));
  void wash("", 0, 900);
  sheet.hidden = false;
  draw();
}
