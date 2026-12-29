// The big screen: the room's shared view of a hunt.
import QRCode from "qrcode";
import { pieces } from "yonder-kit/clue";
import type { Hunter, Snapshot } from "./chain.ts";
import { Refusal, spot } from "./chain.ts";
import { now } from "./clock.ts";
import type { Helm } from "./helm.ts";
import { drawing, finders, homes as homesOf, meetings, results } from "./crew.ts";
import { follow } from "./follow.ts";
import { pageUrl, patch } from "./live.ts";
import { clockAt, open, openings, whole } from "./pieces.ts";
import { savePoster } from "./poster.ts";
import { beaconSound, meetSound, tick as click } from "./audio.ts";
import { fullScreen, stayAwake } from "./device.ts";
import { card, wash } from "./show.ts";
import { clockText, h, nth, plural, xlm } from "./ui.ts";

export async function screen(root: HTMLElement, helm: Helm, id: number) {
  const { chain, galaxy, stage } = helm;
  const first = await chain.snapshot(id);
  if (!first) throw new Refusal(3);
  let live: Snapshot = first;
  const sector = await patch(galaxy, live.hunt.organiser, live.hunt.title), { stars } = sector;
  const names = new Map(stars.map((s) => [spot(s), s.name]));
  const over = () => now() >= live.hunt.endsAt;

  /** The pieces, if the clue is a shared one, and how many everyone can see. */
  const split = pieces(live.hunt.clue), shown = () => (split ? open(live.hunt, split.length, now()) : new Set<number>());
  const clue = h("div.clue"), clock = h("div.clock"), help = h("div"), tip = h("div"), news = h("ol.news", { ariaLive: "polite" }), tally = h("p.tally"), end = h("section.finale", { hidden: true });
  const link = pageUrl(`play/${id}`);
  root.append(
    h("section.brief", {}, h("h1", {}, live.hunt.title), clue, help),
    h("aside.scan", {}, clock, h("img.qr", { src: await QRCode.toDataURL(link, { margin: 1, width: 520 }), alt: "QR code to join" }), h("p", {}, "Scan to join"), h("p.small", {}, `Hunt number ${id}`), tip, fullScreen()),
    h("footer.live", {}, tally, news, h("p.small.sky", {}, "Each shooting star is a real transaction on Stellar")), end);
  stayAwake();
  helm.chart(sector);
  const { sea } = helm;
  sea.drifting = true;
  sea.home();
  helm.leaveTitle();
  stage.showSea();
  void wash("", 0, 1500);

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
  /** One winner at a time: those who find it together take turns. */
  let turn = 0;
  const flare = (p: Hunter) => {
    const start = Math.max(Date.now(), turn);
    turn = start + 2500;
    setTimeout(() => herald(p), start - Date.now());
  };
  const herald = (p: Hunter) => {
    root.querySelector(".flare")?.remove();
    const el = h("div.flare", {}, h("small", {}, p.place === 1 ? "The star is found" : `${nth(p.place)} place`), h("strong", {}, p.nickname), live.hunt.prize > 0n && h("span", {}, `${xlm(live.hunt.prize)} paid on Stellar`));
    root.append(el);
    beaconSound();
    stage.flash = 1.2;
    setTimeout(() => (stage.flash = 0), 1800);
    setTimeout(() => el.remove(), 7000);
  };

  function tell() {
    if (!split) return clue.replaceChildren(live.hunt.clue);
    const known = shown(), first = openings(live.hunt, split.length)[0];
    clue.replaceChildren(...(known.size < split.length ? [h("p", {}, "Each of you holds one piece of the clue. Meet people to see theirs.")] : []),
      h("p.pieces", {}, ...split.map((_, i) => h(known.has(i) ? "i.lit" : "i")), h("span", {}, known.size ? `${known.size} of ${split.length} open to all` : `${split.length} pieces, open to all from ${clockAt(live.hunt, first)}`)),
      ...(known.size ? [h("p", {}, split.filter((_, i) => known.has(i)).join(" "))] : []));
  }

  let seen: Snapshot | null = null, finished = false, told = shown().size;
  tell();
  function draw() {
    const was = new Map(seen?.crew.map((p) => [p.address, p]) ?? []);
    const flares: Hunter[] = [];
    if (seen && live.crew.length > seen.crew.length) click();
    for (const p of live.crew) {
      const old = was.get(p.address);
      if (seen && !old) say(`${p.nickname} came aboard`);
      if (seen && p.home && !old?.home) say(`${p.nickname} claimed ${names.get(spot(p.home)) ?? "a star"}`, "claim");
      if (seen && p.place && !old?.place) say(`${p.nickname} found the hidden star!`, "win"), flares.push(p);
    }
    const pair = ([a, b]: Hunter[]) => `${a.address} ${b.address}`, met = meetings(live.crew), before = new Set(seen ? meetings(seen.crew).map(pair) : []);
    const fresh = seen ? met.filter((m) => !before.has(pair(m))) : [];
    for (const [a, b] of fresh) say(`${a.nickname} met ${b.nickname}`, "claim");
    if (fresh.length) meetSound();
    if (split && seen) for (const p of whole(live.crew, split.length)) if (!whole(seen.crew, split.length).some((q) => q.address === p.address)) say(`${p.nickname} has the whole clue`, "claim");
    if (!over()) sea.join(met.length ? drawing(live.crew, sector.centre).bright : []);
    if (seen && live.hints.length > seen.hints.length) say("A new hint has arrived", "claim");
    flares.sort((a, b) => a.place - b.place).forEach(flare);
    sea.tag(live.crew.filter((p) => p.home).map((p) => ship(p, !!seen && !was.get(p.address)?.home)));
    const r = results(live.crew);
    help.replaceChildren(...live.hints.map((t) => h("p.hint", {}, t.text)));
    tip.replaceChildren(...(r.settled > 1 && !over() ? [h("p.tip", {}, "Got a star? Tap ", h("b", {}, "Meet someone"), split ? " and scan a neighbour's phone. You each see the other's piece." : " and scan a neighbour's phone. A line will join your two stars.")] : []));
    tally.textContent = `${plural(r.joined, "explorer")} aboard · ${plural(r.settled, "star")} claimed · ${r.meetings ? `${plural(r.meetings, "meeting")} · ` : ""}${r.found} of ${plural(live.hunt.places, "prize")} won`;
    const news = seen && !seen.revealed && live.revealed;
    seen = live;
    if (over()) finale();
    if (news) void unveil();
  }

  /** The answer: the whole room flies to the hidden star, then back to its constellation. */
  async function unveil() {
    const star = galaxy.systemAt(live.revealed!.x, live.revealed!.y);
    if (!star) return;
    root.classList.add("unveiling");
    await helm.hop(star, false);
    card(star.name, "The hidden star");
    await new Promise((r) => setTimeout(r, 11_000));
    root.classList.remove("unveiling");
    await helm.map();
  }

  function finale() {
    const homes = homesOf(live.crew, sector.centre), r = results(live.crew), winners = finders(live.crew);
    root.classList.add("over");
    if (!finished) {
      finished = true;
      sea.light(homes);
      sea.drifting = false;
      sea.inset(innerHeight * 0.3);
      stage.setFloor(innerHeight * 0.3);
      sea.frame(homes, 1.45);
    }
    const { bright, faint } = drawing(live.crew, sector.centre);
    sea.join(bright, faint);
    end.hidden = false;
    end.replaceChildren(
      h("small", {}, "Your constellation"),
      h("h2", {}, homes.length ? `${plural(homes.length, "star")}${r.meetings ? ` and ${plural(r.meetings, "meeting")}, made` : ", claimed"} by this room` : "No stars were claimed"),
      h("p", {}, [winners.length ? `Found by ${winners.map((p) => p.nickname).join(", ")}` : "Nobody found the hidden star", live.revealed && `It was ${names.get(spot(live.revealed)) ?? spot(live.revealed)}`, r.found > 1 && `${clockText(r.typical!)} to find it, typically`, r.meetings > 0 && "Bright lines join people who met"].filter(Boolean).join(" · ")),
      ...(homes.length ? [h("div.row", {}, h("button.contact-button", { onclick: () => void savePoster(live, sector) }, "Save the poster"), h("a", { href: `#/report/${id}` }, "The full report"), live.hunt.listed && h("a", { href: "#/events" }, "The map of events"))] : []));
  }

  follow(chain, id, 2500, (s) => {
    const same = JSON.stringify([s.crew, s.hints, s.revealed]) === JSON.stringify([live.crew, live.hints, live.revealed]);
    live = s;
    if (!same) draw();
  }, (lost) => root.classList.toggle("lost", lost));
  setInterval(() => {
    const left = live.hunt.endsAt - now();
    clock.textContent = clockText(left);
    clock.classList.toggle("soon", left < 60);
    if (shown().size > told && !over()) {
      told = shown().size;
      tell();
      say(told === split!.length ? "The whole clue is open to everyone" : "A piece of the clue is open to everyone", "claim");
      beaconSound();
    }
    if (over() && !finished) draw();
  }, 250);
  draw();
}
