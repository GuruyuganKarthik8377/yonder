// A player's page, made for a phone: come aboard, fly to a home star and claim
// it, then work out the clue and fly from star to star until one opens.
import { FACTS, factsOf, matching } from "yonder-kit/clue";
import type { Fact, Facts } from "yonder-kit/clue";
import type { System } from "yonder-kit/galaxy";
import { keyAt, opens, sign } from "yonder-kit/hunt";
import { tick as click } from "./audio.ts";
import type { Place, Receipt, Snapshot } from "./chain.ts";
import { plain, Refusal, spot } from "./chain.ts";
import { constellation, finders } from "./crew.ts";
import { floating } from "./floating.ts";
import type { Helm } from "./helm.ts";
import { follow, patch } from "./live.ts";
import { ignite } from "./moments.ts";
import { guest, markFunded, ruledOut, ruleOut } from "./session.ts";
import { $, reducedMotion, sleep, wash } from "./show.ts";
import { busy, clockText, h, now, nth, plural, xlm } from "./ui.ts";

const CLASS_NAMES = ["Blue giant", "Blue-white", "White", "Yellow-white", "Yellow dwarf", "Orange dwarf", "Red dwarf"];
/** Lighting up more stars than this says nothing. */
const MANY = 400;

export async function play(root: HTMLElement, helm: Helm, id: number) {
  const { chain, galaxy, stage } = helm;
  const first = await chain.snapshot(id);
  if (!first) throw new Refusal(3);
  let live: Snapshot = first;
  const sector = await patch(galaxy, live.hunt.organiser, live.hunt.title), { stars } = sector;
  const at = new Map(stars.map((s) => [spot(s), s]));
  const key = guest(), address = key.publicKey();
  const gone = ruledOut(chain.contract, id);
  const filter: Facts = {};
  let error = "", note = "", receipt: Receipt | null = null, landed = false, found = false, aboard = false;

  helm.chart(sector);
  const { sea } = helm;
  sea.home();
  stage.onPick = (i) => void stage.flyTo(i);

  const clock = h("span.clock"), sheet = h("section.sheet", { ariaLive: "polite", hidden: true });
  root.append(h("p.hunt__bar", {}, h("strong", {}, live.hunt.title), clock), sheet);
  const fit = () => {
    const phone = innerWidth <= 760, away = sheet.hidden || sheet.inert, tall = away ? 0 : sheet.offsetHeight;
    stage.setFloor(phone ? tall : 0);
    const side = phone || away ? 0 : sheet.offsetLeft + sheet.offsetWidth;
    sea.inset(phone ? tall : 0, side);
    stage.setPanel(side);
  };
  new ResizeObserver(fit).observe(sheet);
  addEventListener("resize", fit);

  const me = () => live.crew.find((p) => p.address === address);
  const over = () => now() >= live.hunt.endsAt;
  const step = () => (over() ? "over" : !me() || !aboard ? "join" : !me()!.home ? "settle" : landed ? "landed" : me()!.place ? "won" : live.hunt.finders >= live.hunt.places ? "full" : "hunt");
  const fail = (e: unknown) => ((error = plain(e)), draw());
  const proof = () => receipt && h("p.receipt", {}, `Written to Stellar in ${receipt.seconds.toFixed(1)} seconds. `, chain.link(receipt) && h("a", { href: chain.link(receipt), target: "_blank", rel: "noopener" }, "See it"));
  const button = (label: string, props: Record<string, unknown>) => h("button.contact-button", props, label);
  const link = (label: string, onclick: () => void) => h("button.log__link", { onclick: () => (click(), onclick()) }, label);

  // --- Coming aboard: on the title, over the sunrise ---

  function title() {
    const { hunt } = live, title = $("opening"), name = h("input.f", { type: "text", maxLength: 20, placeholder: "Your nickname", ariaLabel: "Your nickname", autocomplete: "off", required: true });
    const go = h("button.contact-button.opening__start-button", {}, "Come aboard"), wrong = h("p.err", { role: "alert" });
    const enter = (e: Event) => {
      e.preventDefault();
      if (go.disabled) return;
      wrong.textContent = "";
      void busy(go, "Making your account", async (say) => {
        await chain.fund(address);
        markFunded(address);
        say("Joining the hunt");
        receipt = await chain.join(key, id, name.value.trim()).catch((e) => {
          if (e instanceof Refusal && e.code === 9) return null; // joined in another tab
          throw e;
        });
        await feed.look();
        await rise();
      }, (e) => (wrong.textContent = plain(e)));
    };
    title.querySelector(".opening__line")!.textContent = "A star hunt";
    title.querySelector(".opening__subtitle")!.replaceChildren(h("b", {}, hunt.title), hunt.prize ? `Find the hidden star and win ${xlm(hunt.prize)} of test money.` : `The first ${plural(hunt.places, "finder")} win.`);
    title.querySelector(".opening__start")!.replaceWith(h("form.opening__start.aboard", { onsubmit: enter }, name, go, wrong,
      h("small", {}, "No wallet needed: this makes you a Stellar account on the test network. Your nickname will be public, so don't use your full name.")));
    title.classList.add("opening--ready");
  }

  /** From the title into the stars. */
  async function rise() {
    aboard = true;
    helm.leaveTitle();
    await stage.dive(2);
    await helm.map();
    sheet.hidden = false;
    draw();
  }

  // --- The sheet ---

  function settle() {
    sea.light(null);
    const s = helm.at;
    if (!s) {
      const surprise = button("Pick one for me", { onclick: () => void busy(surprise, "Looking", another, fail) });
      return [proof(), h("h2", {}, "First, choose a home star."), h("p", {}, "Tap any star to fly there. The one you claim is yours for good, and your ship docks there on the big screen."), h("div.row", {}, surprise)];
    }
    const claim = button("Make it mine", {
      onclick: () => void busy(claim, "Writing your name on it", async () => {
        error = "";
        receipt = await ignite(stage, () => chain.claim(key, s));
        landed = true;
        await Promise.all([feed.look(), watch(3.2)]);
      }, fail).finally(draw),
    });
    const next = link("Another", () => void another().catch(fail));
    return [proof(), facts(s), h("div.row", {}, claim, next, link("Back to the stars", () => void back()))];
  }
  /** A nice one that is still free: with worlds, and rarer than most. */
  async function another() {
    error = "";
    const nice = stars.filter((s) => s.planets.length > 2 && s.star.cls < 6);
    const few = Array.from({ length: 12 }, () => nice[Math.floor(Math.random() * nice.length)]);
    const used = await chain.claimed(few);
    await visit(few.find((s) => !used.has(spot(s))) ?? few[0]);
  }

  /** Their first star: a moment of its own. */
  const moment = () => [
    h("p.moment", {}, "Your first star"),
    h("h2", {}, `${at.get(spot(me()!.home!))!.name} is yours, for good.`),
    proof(), mine(),
    h("div.row", {}, button("Now find the hidden star", { onclick: () => ((landed = false), (receipt = null), void back()) })),
  ];

  const fitting = () => matching(stars, filter);
  const chosen = () => FACTS.some((f) => filter[f] !== undefined);
  function hunt() {
    const matches = fitting(), left = matches.filter((s) => !gone.has(spot(s))), set = chosen(), few = set && left.length <= MANY;
    sea.light(set ? (few ? left : matches) : null);
    const s = helm.at;
    if (!s)
      return [
        proof(), h("p.clue", {}, live.hunt.clue), ...live.hints.map((t) => h("p.hint", {}, t.text)), chips(), note && h("p.note", {}, note),
        h("p.count", {}, set ? (left.length ? h("strong", {}, plural(left.length, "star fits", "stars fit")) : h("strong", {}, "No star fits.")) : "Match the clue, and the stars that fit will light up.",
          !!set && !!left.length && (few ? button("Fly there", { onclick: () => void visit(left[0]) }) : " Add another fact.")),
      ];
    const searched = gone.has(spot(s)), others = left.filter((o) => o !== s);
    const next = others.length > 0 && few && (searched ? button(`Next star · ${others.length} left`, { onclick: () => void visit(nearest(others, s)) }) : link(`Next of ${others.length + 1}`, () => void visit(others[(left.indexOf(s) + 1) % others.length])));
    const search = !searched && button(found ? "Try again" : "Search this system", { onclick: () => void busy(search as HTMLButtonElement, "Searching", (say) => look(s, say), fail).finally(draw) });
    return [
      h("p.clue", {}, live.hunt.clue), ...live.hints.slice(-1).map((t) => h("p.hint", {}, t.text)),
      facts(s), note && h("p.note", {}, note),
      h("div.row", {}, search, next, link("Back to the stars", () => void back())),
    ];
  }
  async function look(s: System, say: (doing: string) => void) {
    error = note = "";
    const { organiser, title, endsAt, lock } = live.hunt, terms = { organiser, title, endsAt };
    const [open] = await Promise.all([opens(terms, lock, s.x, s.y), sleep(500)]);
    if (!open) {
      gone.add(spot(s));
      ruleOut(chain.contract, id, gone);
      note = `Nothing here. ${s.name} is ruled out.`;
      return;
    }
    found = true;
    say("You found it! Telling Stellar");
    const secret = await keyAt(terms, s.x, s.y);
    const { prize } = live.hunt;
    receipt = await ignite(stage, () => chain.solve(key, id, sign(secret, chain.contract, id, address)), ({ place }) => {
      const rank = place === 1 ? "First to find it" : `${nth(place)} place`;
      return prize ? { big: xlm(prize), small: rank } : { big: "Found it", small: rank };
    });
    stage.sweep(8.5);
    await Promise.all([feed.look(), watch(8)]);
  }

  function chips() {
    const box = h("div.chips");
    const cycle = (fact: Fact, label: (v: any) => string, values: any[]) => {
      const v = filter[fact];
      const el = h("select", {
        ariaLabel: label(undefined), className: v === undefined ? "" : "on",
        onchange: () => {
          const i = Number(el.value);
          if (i < 0) delete filter[fact];
          else (filter as any)[fact] = values[i];
          receipt = null;
          note = "";
          click();
          draw();
          const left = fitting();
          if (left.length && left.length <= MANY) sea.frame(left);
          else sea.home();
        },
      }, h("option", { value: "-1" }, label(undefined)), ...values.map((x, i) => h("option", { value: String(i), selected: x === v }, label(x))));
      box.append(el);
    };
    const some = (one: string, any: string) => (n: number | undefined) => (n === undefined ? any : n === 0 ? `No ${one}s` : plural(n, one));
    cycle("cls", (c) => (c === undefined ? "Star" : CLASS_NAMES[c]), [6, 5, 4, 3, 2, 1, 0]);
    cycle("worlds", some("world", "Worlds"), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
    cycle("living", (n) => (n === undefined ? "Life" : n === 0 ? "No life" : `Life on ${n}`), [0, 1, 2, 3]);
    cycle("ringed", (n) => (n === undefined ? "Rings" : n === 0 ? "No rings" : `Rings on ${n}`), [0, 1, 2, 3, 4]);
    cycle("comet", (v) => (v === undefined ? "Comet" : v ? "A comet" : "No comet"), [true, false]);
    cycle("belt", (v) => (v === undefined ? "Belt" : v ? "Asteroid belt" : "No belt"), [true, false]);
    cycle("initial", (v) => (v === undefined ? "Name" : `Name: ${v}…`), [..."BCDGKLMNPQRSTVXYZ"]);
    return box;
  }

  function facts(s: System) {
    const f = factsOf(s);
    return h("div.star", {}, h("h3", {}, h("i", { style: `background:${s.star.color}` }), s.name, h("span", { className: `rarity ${s.star.rarity.toLowerCase()}` }, s.star.rarity)),
      h("p", {}, [`${s.star.spectral} ${s.star.kind}`, plural(f.worlds, "world"), f.living && `life on ${f.living}`, f.ringed && `rings on ${f.ringed}`, f.comet && "comet", f.belt && "asteroid belt"].filter(Boolean).join(" · ")));
  }

  function won() {
    sea.light(null);
    const p = me()!;
    return [
      h("p.moment", {}, p.place === 1 ? "First to find it" : `${nth(p.place)} place`),
      h("h2", {}, "You found the hidden star."),
      h("p", {}, live.hunt.prize ? `${xlm(live.hunt.prize)} is already in your account.` : "Your place is on Stellar for good.", " Keep it secret: others are still looking."),
      proof(), mine(), helm.at && h("div.row", {}, link("Back to the stars", () => void back())),
    ];
  }
  const full = () => [h("h2", {}, "Every prize has been won."), h("p", {}, "Watch the big screen for the constellation you all made."), mine()];

  function ended() {
    const homes = live.crew.flatMap((p) => p.home ?? []);
    sea.light(homes);
    sea.join(constellation(homes));
    sea.frame(homes);
    const r = live.revealed && at.get(spot(live.revealed)), winners = finders(live.crew), home = me()?.home;
    return [
      h("h2", {}, "The hunt is over."),
      h("p", {}, winners.length ? `Found by ${winners.map((p) => p.nickname).join(", ")}.` : "Nobody found it this time."),
      r ? h("p", {}, "It was hidden at ", h("strong", {}, r.name), ". ", verdict) : h("p.small", {}, "The organiser has not revealed the star yet."),
      h("p", {}, "The lines join the stars you all claimed: your own constellation."),
      home && mine(),
      h("div.row", {}, h("a.contact-button", { href: home ? `#${spot(home)}` : "#" }, home ? "Explore from your star" : "Explore Yonder")),
    ];
  }
  const verdict = h("span");
  let verified = "";
  async function verify(r: Place) {
    if (verified === spot(r)) return;
    verified = spot(r);
    const { organiser, title, endsAt, lock } = live.hunt;
    const fair = await opens({ organiser, title, endsAt }, lock, r.x, r.y);
    verdict.className = fair ? "good" : "err";
    verdict.textContent = fair ? "Checked by your browser: this star opens the lock." : "Warning: this star does not open the lock.";
  }

  const picture = h("div.certificate");
  let pictured = "";
  function mine() {
    const home = me()?.home;
    if (!home) return null;
    if (pictured !== spot(home)) {
      pictured = spot(home);
      picture.replaceChildren(h("p.small", {}, "Your certificate, drawn by the contract. It can never be sold or moved."));
      void chain.certificate(home).then((src) => src && picture.prepend(floating(src, `Certificate of discovery for ${at.get(spot(home))?.name}`, at.get(spot(home))?.star.color ?? "#fff")), () => (pictured = ""));
    }
    return picture;
  }

  // --- Moving about ---

  async function visit(s: System) {
    note = error = "";
    receipt = null;
    const going = helm.hop(s);
    await sleep(700); // the sheet changes under the flash
    draw();
    await going;
    draw();
  }
  async function back() {
    note = "";
    await helm.map();
    const left = fitting().filter((s) => !gone.has(spot(s)));
    if (step() === "hunt" && chosen() && left.length <= MANY) sea.frame(left);
    else sea.home();
    draw();
  }
  /** Clears the screen for something worth seeing, until it is over or they touch it. */
  async function watch(sec: number) {
    if (reducedMotion) return;
    sheet.inert = true;
    fit();
    let touched = () => {};
    const touch = new Promise<void>((r) => (touched = r));
    await sleep(600); // the tap that began it doesn't end it
    addEventListener("pointerdown", touched);
    addEventListener("keydown", touched);
    await Promise.race([sleep(sec * 1000 - 600), touch]);
    removeEventListener("pointerdown", touched);
    removeEventListener("keydown", touched);
    sheet.inert = false;
    fit();
  }

  // --- Drawing ---

  let shown = "";
  function draw() {
    const now = step();
    if (now === "join") return; // the title is showing
    if (now === "over" && helm.at) return void helm.map().then(draw);
    shown = now;
    const parts = { settle, landed: moment, hunt, won, full, over: ended }[now]();
    sheet.replaceChildren(...[...parts, error && h("p.err", { role: "alert" }, error)].filter((p) => p instanceof HTMLElement));
    sheet.dataset.stage = now;
    const home = me()?.home;
    sea.tag(now === "over" ? live.crew.filter((p) => p.home).map((p) => ({ star: p.home!, el: name(p.nickname, p.address === address) })) : home ? [{ star: home, el: name("Home", true) }] : []);
  }
  sea.onpick = (s) => {
    const now = step();
    click();
    if (now === "settle") {
      error = "";
      void chain.claimed([s]).then((c) => (c.size ? ((error = `${s.name} is already claimed. Pick another.`), draw()) : visit(s)), fail);
    } else if (now === "hunt" && !found && chosen() && matching([s], filter).length) void visit(s);
  };

  const state = () => JSON.stringify([step(), live.hints.length, me()?.home, me()?.place, live.revealed, step() === "over" && live.crew.length]);
  let before = state();
  const changed = () => {
    if (state() === before || sheet.querySelector(".busy")) return;
    before = state();
    if (shown || step() === "over") sheet.hidden || draw();
  };
  const feed = follow(chain, id, 4000, (s) => {
    live = s;
    if (s.revealed) void verify(s.revealed);
    changed();
  });
  setInterval(() => {
    clock.textContent = over() ? "Finished" : clockText(live.hunt.endsAt - now());
    if (over() && sheet.hidden) void straightIn();
    changed();
  }, 500);
  if (live.revealed) void verify(live.revealed);

  /** Someone who is already aboard, or came after the end, skips the title. */
  let going = false;
  async function straightIn() {
    if (going) return;
    going = aboard = true;
    helm.leaveTitle();
    stage.showSea();
    void wash("", 0, 900);
    sheet.hidden = false;
    draw();
  }
  if (me() || over()) await straightIn();
  else title();
}

const name = (text: string, me: boolean) => h("span.name", { className: me ? "name me" : "name" }, h("b", {}, text));
const nearest = (stars: System[], to: Place) =>
  stars.reduce((a, b) => (Math.hypot(b.x - to.x, b.y - to.y) < Math.hypot(a.x - to.x, a.y - to.y) ? b : a));
