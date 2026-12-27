// An event's report: what happened in a hunt, on a page anyone can open and check.
// Every number is read from Stellar as the page opens.
import type { Hunter, Place, Snapshot } from "./chain.ts";
import { Refusal, spot } from "./chain.ts";
import { now } from "./clock.ts";
import { drawing, finders, homes, meetings, results } from "./crew.ts";
import type { Helm } from "./helm.ts";
import { pieces } from "yonder-kit/clue";
import { opens } from "yonder-kit/hunt";
import { follow } from "./follow.ts";
import { pageUrl, patch } from "./live.ts";
import { whole } from "./pieces.ts";
import { savePoster } from "./poster.ts";
import { copyLink, link, Sheet } from "./sheet.ts";
import { wash } from "./show.ts";
import { clockText, dayText, h, nth, plural, short, spell, xlm } from "./ui.ts";

export async function report(root: HTMLElement, helm: Helm, id: number) {
  const { chain, galaxy, stage } = helm;
  const first = await chain.snapshot(id);
  if (!first) throw new Refusal(3);
  let live: Snapshot = first, fair: boolean | null = null;
  /** The players whose guest account a wallet has taken over. */
  let kept = new Set<string>();
  const { hunt } = live, sector = await patch(galaxy, hunt.organiser, hunt.title);
  helm.chart(sector);
  const { sea } = helm, page = new Sheet(helm), sheet = page.el;
  sheet.classList.add("report");
  root.replaceChildren(h("div.hunt__bar", {}, h("span", {}, "Event report")), sheet);
  const over = () => now() >= hunt.endsAt;
  const star = (p: Place) => galaxy.systemAt(p.x, p.y)?.name ?? spot(p);
  const out = (label: string, address: string) => (chain.about(address) ? h("a", { href: chain.about(address), target: "_blank", rel: "noopener" }, label) : label);
  const share = link("Copy a link", () => void copyLink(share, pageUrl(`report/${id}`)));

  function draw() {
    const { crew, hints, revealed } = live, r = results(crew), { prize, places, refunded } = live.hunt;
    // Opening it, every seat, claim, find, meeting and hint, then the reveal and the refund.
    const sent = 1 + r.joined + r.settled + r.found + r.meetings + hints.length + (revealed ? 1 : 0) + (refunded ? 1 : 0);
    const figures: [string, string][] = [
      [String(r.joined), r.joined === 1 ? "account joined" : "accounts joined"],
      [String(r.settled), r.settled === 1 ? "star claimed" : "stars claimed"],
      [`${r.found} of ${places}`, "found the hidden star"],
      ...(r.meetings ? [[String(r.meetings), r.meetings === 1 ? "meeting" : "meetings"], [`${r.mixed} of ${r.joined}`, "met someone"]] as [string, string][] : []),
      ...(kept.size ? [[`${kept.size} of ${r.joined}`, "kept their account"]] as [string, string][] : []),
      [String(sent), sent === 1 ? "transaction" : "transactions"],
    ];
    const keeping = kept.size > 0 && `${plural(kept.size, "player")} handed their guest account to a key of their own, such as a wallet's, and retired the one their browser made. The account and its star stayed the same.`;
    const pace = [r.settling !== null && `Half of those who claimed a star had it within ${spell(r.settling)} of joining.`, r.typical !== null && `Finding the hidden one took ${spell(r.typical)}, typically.`].filter(Boolean).join(" ");
    const paid = prize > 0n && (!r.found ? refunded && `Nobody won, so all ${xlm(prize * BigInt(places))} went back to the host.` : `${xlm(prize * BigInt(r.found))} in prizes, paid by the contract as each finder was right.${refunded && r.found < places ? ` The other ${xlm(prize * BigInt(places - r.found))} went back to the host.` : ""}`);
    const most = Math.max(0, ...crew.map((p) => p.met.length)), social = crew.filter((p) => p.met.length === most);
    const mixing = r.meetings > 0 && `${most > 1 && social.length <= 3 ? `${social.map((p) => p.nickname).join(" and ")} met the most people: ${most}${social.length > 1 ? " each" : ""}. ` : ""}Both people signed every meeting, and the bright lines on the map show who met whom.`;
    const split = pieces(live.hunt.clue), all = split ? whole(crew, split.length).length : 0;
    const sharing = split && `The clue was shared out in ${split.length} pieces, one to a player. ${all ? `${plural(all, "person", "people")} collected all of them by meeting people.` : over() ? "Nobody collected them all by meeting people, so the rest opened with time." : ""}`;
    const people = [...finders(crew), ...crew.filter((p) => !p.place)];
    sheet.replaceChildren(...[
      h("header", {}, h("p.moment", {}, over() ? dayText(hunt.startedAt) : "Still running"), h("h1", {}, hunt.title), h("p", {}, `${spell(hunt.endsAt - hunt.startedAt)} long, hosted by `, out(short(hunt.organiser), hunt.organiser), ".")),
      h("p.source", {}, "Read from ", out("the contract", chain.contract), " on Stellar as this page opened. Nobody can edit it, the host included."),
      h("dl.figures", {}, ...figures.map(([n, what]) => h("div", {}, h("dd", {}, n), h("dt", {}, what)))),
      pace && h("p", {}, pace), mixing && h("p", {}, mixing), sharing && h("p", {}, sharing), paid && h("p", {}, paid), keeping && h("p", {}, keeping),
      revealed && h("p", {}, `The star was hidden at ${star(revealed)}. `, fair !== null && h("span", { className: fair ? "good" : "err" }, fair ? "Your browser just checked it: this star opens the lock." : "Warning: this star does not open the lock.")),
      over() && !revealed && h("p.small", {}, "The host has not revealed the hidden star yet."),
      crew.length > 0 && h("table", {}, h("tr", {}, ...["Explorer", "Their star", "Found it", ...(r.meetings ? ["Met"] : []), ...(kept.size ? ["Kept"] : [])].map((t) => h("th", {}, t))),
        ...people.map((p) => h("tr", {}, h("td", {}, out(p.nickname, p.address)), h("td", {}, p.home ? h("a", { href: `#cert=${spot(p.home)}` }, star(p.home)) : "-"), h("td", {}, p.place ? `${nth(p.place)}, ${clockText(p.solvedAt - p.joinedAt)}` : "-"), r.meetings > 0 && h("td", {}, p.met.length ? String(p.met.length) : "-"), kept.size > 0 && h("td", {}, kept.has(p.address) ? "Yes" : "-")))),
      h("p.small", {}, "This page counts accounts, not people: one person can play from two phones, and a meeting shows that two accounts signed, not that they stood together."),
      h("div.row", {}, share, homes(crew, sector.centre).length > 0 && link("Save the poster", () => void savePoster(live, sector)), crew.length > 0 && link("Spreadsheet", () => saveSheet(live, kept)), h("a", { href: "#/events" }, "All events")),
    ].filter((p) => p instanceof HTMLElement));
  }

  /** The constellation behind the page. */
  function sketch() {
    const stars = homes(live.crew, sector.centre), { bright, faint } = drawing(live.crew, sector.centre);
    sea.light(stars.length ? stars : null);
    sea.join(bright, faint);
    sea.frame(stars, 1.45);
    sea.tag(live.crew.filter((p) => p.home).map((p) => ({ star: p.home!, el: h("span.name", { className: p.place ? "name me" : "name" }, h("b", {}, p.nickname)) })));
  }
  async function check() {
    if (fair !== null || !live.revealed) return;
    fair = await opens(hunt, hunt.lock, live.revealed.x, live.revealed.y);
    draw();
  }

  /** Who kept their account. It can happen days later, so it is asked whenever the page opens. */
  async function whoKept() {
    const { crew } = live, keys = await chain.keys(crew.map((p) => p.address));
    kept = new Set(crew.filter((_, i) => keys[i] && !keys[i].own && keys[i].others.length > 0).map((p) => p.address));
    if (kept.size) draw();
  }

  helm.leaveTitle();
  stage.showSea();
  void wash("", 0, 900);
  sheet.hidden = false;
  draw();
  sketch();
  void check();
  void whoKept().catch(() => {}); // the rest of the report stands without it
  if (live.revealed && live.hunt.refunded) return; // nothing more can happen
  const ending = over() ? 0 : setInterval(() => over() && (clearInterval(ending), draw()), 1000);
  follow(chain, id, 5000, (s) => {
    const people = (x: Snapshot) => JSON.stringify(x.crew), same = people(s) === people(live);
    if (same && s.hints.length === live.hints.length && !!s.revealed === !!live.revealed && s.hunt.refunded === live.hunt.refunded) return;
    live = s;
    draw();
    if (!same) sketch();
    void check();
  }, (lost) => root.classList.toggle("lost", lost));
}

/** The results as a spreadsheet. */
export function saveSheet({ hunt, crew }: Snapshot, kept?: Set<string>) {
  const time = (at: number) => (at ? new Date(at * 1000).toISOString() : "");
  const pairs = meetings(crew), friends = (p: Hunter) => pairs.flatMap(([a, b]) => (a === p ? [b.nickname] : b === p ? [a.nickname] : [])).join("; ");
  const rows = [["nickname", "address", "joined", "home star", "claimed", "place", "seconds to find", "met", ...(kept?.size ? ["kept their account"] : [])],
    ...[...finders(crew), ...crew.filter((p) => !p.place)].map((p) => [p.nickname, p.address, time(p.joinedAt), p.home ? spot(p.home) : "", time(p.settledAt), p.place || "", p.place ? p.solvedAt - p.joinedAt : "", friends(p), ...(kept?.size ? [kept.has(p.address) ? "yes" : ""] : [])])];
  const csv = rows.map((r) => r.map((v) => `"${v}"`).join(",")).join("\n");
  h("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: `yonder-hunt-${hunt.id}.csv` }).click();
}
