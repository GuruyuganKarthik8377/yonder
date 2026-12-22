// The big screen: the room's shared view of a hunt.
import QRCode from "qrcode";
import type { Hunter, Snapshot } from "./chain.ts";
import { Refusal, spot } from "./chain.ts";
import type { World } from "./live.ts";
import { constellation, finders, results } from "./crew.ts";
import { follow, pageUrl, patch } from "./live.ts";
import { savePoster } from "./poster.ts";
import { Sky } from "./sky.ts";
import { clockText, h, now, nth, plural, xlm } from "./ui.ts";

export async function screen(root: HTMLElement, { chain, galaxy }: World, id: number) {
  const first = await chain.snapshot(id);
  if (!first) throw new Refusal(3);
  let live: Snapshot = first;
  const sector = await patch(galaxy, live.hunt.organiser, live.hunt.title), { stars } = sector;
  const names = new Map(stars.map((s) => [spot(s), s.name]));
  const over = () => now() >= live.hunt.endsAt;
  root.classList.add("big");

  const view = h("div.sky"), clock = h("div.clock"), help = h("div"), news = h("ol.news", { ariaLive: "polite" }), tally = h("p.tally"), end = h("section.finale", { hidden: true });
  const link = pageUrl(`play/${id}`);
  root.append(view,
    h("section.brief", {}, h("h1", {}, live.hunt.title), h("p.clue", {}, live.hunt.clue), help),
    h("aside.scan", {}, clock, h("img.qr", { src: await QRCode.toDataURL(link, { margin: 1, width: 520 }), alt: "QR code to join" }), h("p", {}, "Scan to join"), h("p.small", {}, `Hunt number ${id}`)),
    h("footer.live", {}, tally, news), end);
  const sky = new Sky(view, sector);
  sky.drifting = true;
  sky.home();

  const say = (text: string, kind = "") => {
    news.prepend(h("li", { className: kind }, text));
    while (news.children.length > 5) news.lastChild!.remove();
  };
  const ships = new Map<string, HTMLElement>();
  const ship = (p: Hunter, fresh: boolean) => {
    const el = ships.get(p.address) ?? h("span.ship", { className: fresh ? "ship arriving" : "ship" }, h("i"), h("b", {}, p.nickname));
    ships.set(p.address, el);
    el.onanimationend = () => el.classList.remove("arriving");
    el.classList.toggle("winner", !!p.place);
    return { star: p.home!, el };
  };
  const flare = (p: Hunter) => {
    const el = h("div.flare", {}, h("small", {}, p.place === 1 ? "The star is found" : `${nth(p.place)} place`), h("strong", {}, p.nickname), live.hunt.prize > 0n && h("span", {}, `${xlm(live.hunt.prize)} paid on Stellar`));
    root.append(el);
    setTimeout(() => el.remove(), 7000);
  };

  let seen: Snapshot | null = null, finished = false;
  function draw() {
    const was = new Map(seen?.crew.map((p) => [p.address, p]) ?? []);
    const flares: Hunter[] = [];
    for (const p of live.crew) {
      const old = was.get(p.address);
      if (seen && !old) say(`${p.nickname} came aboard`);
      if (seen && p.home && !old?.home) say(`${p.nickname} claimed ${names.get(spot(p.home)) ?? "a star"}`, "claim");
      if (seen && p.place && !old?.place) say(`${p.nickname} found the hidden star!`, "win"), flares.push(p);
    }
    if (seen && live.hints.length > seen.hints.length) say("A new hint has arrived", "claim");
    flares.sort((a, b) => a.place - b.place).forEach((p, i) => setTimeout(() => flare(p), i * 2500));
    sky.tag(live.crew.filter((p) => p.home).map((p) => ship(p, !!seen && !was.get(p.address)?.home)));
    help.replaceChildren(...live.hints.map((t) => h("p.hint", {}, t.text)));
    const r = results(live.crew);
    tally.textContent = `${plural(r.joined, "explorer")} aboard · ${plural(r.settled, "star")} claimed · ${r.found} of ${live.hunt.places} ${live.hunt.places === 1 ? "prize" : "prizes"} won`;
    seen = live;
    if (over()) finale();
  }

  function finale() {
    const homes = live.crew.flatMap((p) => p.home ?? []), r = results(live.crew), winners = finders(live.crew);
    root.classList.add("over");
    if (!finished) {
      finished = true;
      sky.light(homes);
      sky.join(constellation(homes));
      sky.drifting = false;
      sky.inset(innerHeight * 0.3);
      sky.frame(homes);
    }
    end.hidden = false;
    end.replaceChildren(
      h("small", {}, "Your constellation"),
      h("h2", {}, homes.length ? `${plural(homes.length, "star")}, claimed by this room` : "No stars were claimed"),
      h("p", {}, [winners.length ? `Found by ${winners.map((p) => p.nickname).join(", ")}` : "Nobody found the hidden star", live.revealed && `It was ${names.get(spot(live.revealed)) ?? spot(live.revealed)}`, r.found > 1 && `${clockText(r.typical!)} to find it, typically`].filter(Boolean).join(" · ")),
      ...(homes.length ? [h("button", { onclick: () => void savePoster(live, sector) }, "Save the poster")] : []));
  }

  const feed = follow(chain, id, 2500, (s) => {
    const same = JSON.stringify([s.crew, s.hints, s.revealed]) === JSON.stringify([live.crew, live.hints, live.revealed]);
    live = s;
    if (!same) draw();
  }, (lost) => root.classList.toggle("lost", lost));
  const tick = setInterval(() => {
    const left = live.hunt.endsAt - now();
    clock.textContent = clockText(left);
    clock.classList.toggle("soon", left < 60);
    if (over() && !finished) draw();
  }, 250);
  draw();
  return () => (feed.stop(), clearInterval(tick), sky.destroy(), root.classList.remove("big", "over", "lost"));
}
