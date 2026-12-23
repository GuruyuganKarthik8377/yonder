// The Daily Star: one hidden star a day and six jumps to find it. Playing needs
// no account and no network; only claiming a star from the route uses Stellar.
import { fits, REACH, say, sentence } from "yonder-kit/clue";
import { agrees, DAILY, dayAt, endOf, JUMPS, reach, read, starOf, titleOf } from "yonder-kit/daily";
import type { Reading } from "yonder-kit/daily";
import type { System } from "yonder-kit/galaxy";
import { tick as click } from "./audio.ts";
import type { Receipt } from "./chain.ts";
import { plain, Refusal, spot } from "./chain.ts";
import { now } from "./clock.ts";
import { finished, moon, shareText, tally } from "./daybook.ts";
import type { Entry } from "./daybook.ts";
import type { Helm } from "./helm.ts";
import { pageUrl, patch } from "./live.ts";
import { ignite, listen } from "./moments.ts";
import { account, daybook, guest, hasGuest, keepDay } from "./session.ts";
import { about, button, Certificate, colours, link, Sheet, written } from "./sheet.ts";
import { card, wash } from "./show.ts";
import { busy, clockText, h, plural } from "./ui.ts";

/** Up to this many stars pulse. More would drown each other's colours, which are worth reading. */
const FEW = 120;
const HEAT: Record<number, string> = { 1: "It is hotter than this star.", 0: "It is the same colour as this star.", [-1]: "It is cooler than this star." };
const WORLDS: Record<number, string> = { 1: "It has more worlds.", 0: "It has as many worlds.", [-1]: "It has fewer worlds." };
const SIGNAL = ["Faint signal", "Clear signal", "Strong signal"];
const WHERE = ["It is outside the circle.", "It is between the two circles.", "It is inside the circle."];
const brief = (r: Reading) => [SIGNAL[r.signal], ["cooler", "the same colour", "hotter"][r.heat + 1], ["fewer worlds", "as many worlds", "more worlds"][r.worlds + 1]].join(", ").toLowerCase();

export async function daily(root: HTMLElement, helm: Helm, day: number) {
  const { chain, galaxy, stage } = helm;
  const sector = await patch(galaxy, DAILY, titleOf(day)), { stars } = sector;
  const at = new Map(stars.map((s) => [spot(s), s]));
  const { star: hidden, clue } = await starOf(stars, day), told = say(hidden, [clue]);
  const entry: Entry = daybook()[day] ?? { jumps: [], found: false };
  const route = entry.jumps.map((p) => at.get(p)!);
  const save = () => keepDay(day, entry);

  helm.chart(sector);
  const { sea } = helm, page = new Sheet(helm), sheet = page.el, certificate = new Certificate(chain);
  const clock = h("span.clock");
  root.append(h("p.hunt__bar", {}, h("strong", {}, titleOf(day)), clock), sheet);
  stage.onPick = (i) => void stage.flyTo(i);

  const readings = () => route.map((s) => read(s, hidden));
  const left = () => stars.filter((s) => fits(s, told) && route.every((j) => agrees(s, j, read(j, hidden))));
  let aim: System | null = null, error = "", receipt: Receipt | null = null;
  /** An earlier jump whose reading they are looking at again. */
  let recall: number | null = null;
  const newcomer = !Object.values(daybook()).some(finished);

  /** How many others have claimed a star out of this day's sky. */
  let crowd = 0;
  void chain.news(Math.min(6, dayAt(now()) - day + 1)).then((claims) => {
    const me = hasGuest() && guest().publicKey(), { centre } = sector;
    crowd = new Set(claims.filter((c) => c.pilot !== me && Math.max(Math.abs(c.x - centre.x), Math.abs(c.y - centre.y)) <= REACH).map((c) => c.pilot)).size;
    if (crowd && !sheet.inert && !sheet.querySelector(".busy")) draw();
  }, () => {});
  const others = () => crowd > 0 && h("p.note", {}, `${plural(crowd, "other explorer has", "other explorers have")} kept a star from this sky.`);

  // --- The sheet ---

  const pips = (all = true) => {
    const seen = readings();
    return h("p.pips", { ariaLabel: `${plural(route.length, "jump")} of ${JUMPS} used` }, ...Array.from({ length: all ? JUMPS : seen.length }, (_, i) => seen[i] ? h("button", { ariaLabel: `Jump ${i + 1}: ${seen[i].found ? "found it" : brief(seen[i])}`, ariaPressed: String(recall === i), disabled: seen[i].found, onclick: () => (click(), (recall = recall === i ? null : i), draw()) }, moon(seen[i])) : h("span", {}, h("i"))));
  };

  /** The reading of the jump they tapped, or else what the circles mean. */
  function reminder() {
    if (recall !== null && !readings()[recall].found) return h("p.small.recall", {}, `Jump ${recall + 1}, ${route[recall].name}: ${brief(readings()[recall])}.`);
    return !helm.at && route.length > 0 && !finished(entry) && h("p.small.recall", {}, WHERE[readings().at(-1)!.signal], " Tap a moon to read that jump again.");
  }

  /** Over the sea of stars: choosing where to jump. */
  function choosing() {
    const could = left(), s = aim;
    return [
      h("p.clue", {}, sentence(told, clue)),
      !route.length && !s && h("p", {}, `One star is hidden, the same one for everybody today. Find it in ${JUMPS} jumps. Each star you reach says if it is hotter or cooler, has more worlds or fewer, and how near.`),
      !route.length && !s && others(),
      pips(), reminder(),
      s && about(s),
      s && newcomer && !route.length && h("p.note", {}, "Looking is free. A star of a middling colour, near the middle of the lit ones, tells you the most."),
      colours(galaxy, { possible: new Set(could.map((c) => c.star.cls)), chosen: s?.star.cls }),
      h("p.count", {}, h("strong", {}, `${could.length.toLocaleString("en-US")} ${could.length === 1 ? "star is" : "stars are"} still lit`), !s && "Tap one to look at it."),
      h("div.row", {}, s && button("Jump here", { onclick: () => void jump(s) }), link(s ? "Pick another for me" : "Pick one for me", () => choose(could[Math.floor(Math.random() * could.length)]))),
    ];
  }

  /** At a star that was not the one. */
  function heard() {
    const r = readings().at(-1)!, [near, far] = reach(r.signal), out = route.length >= JUMPS, rest = out ? 0 : left().length;
    return [
      about(helm.at!),
      h("ul.heard", {},
        h("li", {}, h("i", {}, moon(r)), `${SIGNAL[r.signal]}: ${far === Infinity ? `over ${near}` : near ? `${near} to ${far}` : `within ${far}`} light years.`),
        h("li", {}, h("i", {}, r.heat ? (r.heat > 0 ? "▲" : "▼") : "="), HEAT[r.heat]),
        h("li", {}, h("i", {}, r.worlds ? (r.worlds > 0 ? "▲" : "▼") : "="), WORLDS[r.worlds])),
      pips(), reminder(),
      h("div.row", {}, out ? button("Show me the hidden star", { onclick: () => void unveil() }) : button(`Back to the stars · ${rest.toLocaleString("en-US")} left`, { onclick: () => void back() })),
    ];
  }

  function results() {
    const { played, found } = tally(daybook()), today = dayAt(now()), yesterday = day - 1;
    const share = button("Share your result", { onclick: () => void send(share) });
    return [
      h("p.moment", {}, entry.found ? `Found in ${plural(route.length, "jump")}` : "It got away"),
      h("h2", {}, `The hidden star was ${hidden.name}.`),
      pips(false), reminder(),
      ...keeping(),
      h("div.row", {}, share, !helm.at && link("Fly there", () => void visit(hidden)), helm.at && link("See your route", () => void back())),
      others(),
      h("p.note", {}, played > 1 && `You have found ${found} of ${played} so far. `, day < today ? "A new star is out." : h("span", {}, "Next star in ", next, ".")),
      h("div.row", {},
        day < today && h("a", { href: "#/daily" }, "Play today’s star"),
        yesterday > 0 && !finished(daybook()[yesterday]) && h("a", { href: `#/daily/${yesterday}` }, "Play yesterday’s star"),
        h("a", { href: `#${spot(hidden)}` }, "Explore Yonder from here")),
    ];
  }
  const next = h("span.clock");

  async function send(share: HTMLButtonElement) {
    const text = shareText(day, readings(), pageUrl("daily"));
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) return await navigator.share({ text });
      await navigator.clipboard.writeText(text);
      share.textContent = "Copied. Paste it anywhere";
    } catch (e) {
      if ((e as Error).name !== "AbortError") (error = "This browser would not share it."), draw();
    }
  }

  // --- Keeping a star from the route ---

  /** What Stellar says about the stars they reached. */
  let offer: { star: System; first: boolean } | null = null, taken = false, asked: "no" | "asking" | "yes" | "failed" = "no";
  const kept = () => (entry.kept?.contract === chain.contract ? at.get(entry.kept.star) : undefined);
  async function ask() {
    if (asked === "asking" || kept()) return;
    asked = "asking";
    try {
      const reached = [...route].reverse(), claimed = await chain.claimed(reached);
      taken = entry.found && claimed.has(spot(hidden));
      const free = reached.find((s) => !claimed.has(spot(s)));
      offer = free ? { star: free, first: free === hidden } : null;
      asked = "yes";
    } catch (e) {
      console.warn("could not read the route", e);
      asked = "failed";
    }
    if (!sheet.querySelector(".busy")) draw();
  }
  function keeping() {
    const mine = kept();
    if (mine) return [receipt && written(chain, receipt), h("p", {}, `${mine.name} is yours, for good. `, h("a", { href: "#/sky" }, "See your sky")), certificate.of(mine)];
    if (asked === "failed") return [h("p.note", {}, "Stellar is not answering, so claiming has to wait. "), link("Try again", () => void ask())];
    if (!offer) return [];
    const { star, first } = offer;
    const claim = button(`Claim ${star.name}`, { onclick: () => void busy(claim, "Flying there", (doing) => keep(star, doing), (e) => {
      error = plain(e);
      if (e instanceof Refusal && e.code === 2) void ask(); // someone was quicker: offer another
    }).finally(draw) });
    return [h("p", {}, first ? "Nobody has claimed it yet. The first to claim it is its discoverer for good." : `${taken ? "Someone claimed it before you, but" : "Take something home:"} ${star.name}, on your route, is still free.`), claim];
  }
  async function keep(s: System, doing: (what: string) => void) {
    error = "";
    if (helm.at !== s) await helm.hop(s);
    receipt = await ignite(stage, async () => {
      const key = await account(chain, doing);
      doing("Writing your name on it");
      return chain.claim(key, s);
    });
    entry.kept = { star: spot(s), contract: chain.contract };
    save();
    await page.clear(3.2);
  }

  // --- Moving about ---

  function choose(s: System) {
    aim = s;
    error = "";
    draw();
    const { x, y, seen } = sea.where(s), { left, right, top } = sheet.getBoundingClientRect();
    if (!seen || x < 20 || x > innerWidth - 20 || y < 100 || (x > left && x < right && y > top)) sea.fly(s, 130);
  }
  async function jump(s: System) {
    aim = recall = null;
    route.push(s);
    const r = read(s, hidden);
    entry.jumps.push(spot(s));
    entry.found = r.found;
    save(); // before it is seen, so that a reload is no second chance
    page.away(true);
    await helm.hop(s);
    await listen(stage, 2.4, r.found ? { big: "Found it", small: `In ${plural(route.length, "jump")}` } : null);
    if (r.found) {
      card("", "");
      stage.sweep(8.5);
      draw();
      await page.clear(8);
    } else page.away(false), draw();
  }
  async function visit(s: System) {
    page.away(true);
    await helm.hop(s);
    page.away(false);
    draw();
  }
  let seen = finished(entry); // whether they have been shown where it was
  const unveil = () => ((seen = true), visit(hidden));
  async function back() {
    await helm.map();
    draw();
    look();
  }
  /** Points the camera at what matters now. */
  function look() {
    const could = left();
    if (finished(entry)) sea.frame([...route, hidden], 1.5);
    else if (route.length && could.length <= 400) sea.frame([...could, route.at(-1)!]);
    else sea.home();
  }

  // --- Drawing ---

  function draw() {
    const over = finished(entry) && (entry.found || seen);
    if (over && asked === "no") void ask();
    const parts: unknown[] = over ? results() : helm.at ? heard() : choosing();
    sheet.replaceChildren(...[...parts, error && h("p.err", { role: "alert" }, error)].filter((p) => p instanceof HTMLElement));
    sheet.dataset.stage = over ? "won" : helm.at ? "heard" : "choosing";
    clock.textContent = over ? "" : route.length < JUMPS ? `Jump ${Math.min(route.length + (helm.at ? 0 : 1), JUMPS)} of ${JUMPS}` : "Last jump";

    const could = left(), last = recall === null ? route.at(-1) : route[recall];
    if (over) sea.light([...route, hidden]);
    else sea.light(could, could.length > FEW);
    sea.join(route.slice(1).map((s, i) => [route[i], s]));
    sea.ring((over && recall === null) || !last || last === hidden ? [] : reach(read(last, hidden).signal).filter((r) => r > 0 && r < Infinity).map((radius) => ({ at: last, radius })));
    sea.tag([
      ...route.filter((s) => s !== hidden).map((star, i) => ({ star, el: tag(over ? star.name : String(i + 1)) })),
      ...(over ? [{ star: hidden, el: tag(hidden.name, "me") }] : aim ? [{ star: aim, el: tag(aim.name, "aim") }] : []),
    ]);
  }
  sea.onpick = (s) => {
    if (finished(entry)) return;
    click();
    choose(s);
  };

  setInterval(() => {
    next.textContent = clockText(endOf(day) - now());
  }, 500);

  helm.leaveTitle();
  stage.showSea();
  void wash("", 0, 900);
  sheet.hidden = false;
  draw();
  look();
}

const tag = (text: string, how = "") => h("span.name", { className: `name ${how}` }, h("b", {}, text));
