// A player's page, made for a phone: come aboard, fly to a home star and claim
// it, then work out the clue and fly from star to star until one opens.
import { FACTS, matching, pieces } from "yonder-kit/clue";
import type { Fact, Facts } from "yonder-kit/clue";
import type { System } from "yonder-kit/galaxy";
import { keyAt, opens, sign } from "yonder-kit/hunt";
import { tick as click } from "./audio.ts";
import type { Hunter, Place, Receipt, Snapshot } from "./chain.ts";
import { plain, Refusal, spot } from "./chain.ts";
import { now } from "./clock.ts";
import { andMet, caughtUp, drawing, finders, homes as homesOf } from "./crew.ts";
import type { Helm } from "./helm.ts";
import { follow } from "./follow.ts";
import { patch } from "./live.ts";
import { lesson } from "./lesson.ts";
import { meeting } from "./meet.ts";
import type { Meeting } from "./meet.ts";
import { ignite } from "./moments.ts";
import { brought, clockAt, hand, helpers, openings } from "./pieces.ts";
import { inviter } from "yonder-kit/meet";
import { connect } from "./connect.ts";
import { keep } from "./keep.ts";
import { stayAwake } from "./device.ts";
import { account, guest, handedOver, hasGuest, keepNickname, keepStep, nickname, player, ruledOut, ruleOut, trail } from "./session.ts";
import { about, button, Certificate, colours, link, progress, Sheet, written } from "./sheet.ts";
import { $, sleep, wash } from "./show.ts";
import type { Signer } from "./signer.ts";
import { store } from "./store.ts";
import { busy, clockText, h, nth, plural, short, xlm } from "./ui.ts";
import { canHaveWallet } from "./wallet.ts";
import { MAX_NICKNAME, nicknamed, tidyNickname } from "./words.ts";

/** Lighting up more stars than this says nothing. */
const MANY = 400;

/** `scanned`: the code of someone they have just met, if that is what brought them here. */
export async function play(root: HTMLElement, helm: Helm, id: number, scanned = "") {
  const { chain, galaxy, stage } = helm;
  const first = await chain.snapshot(id);
  if (!first) throw new Refusal(3);
  let live: Snapshot = first;
  const sector = await patch(galaxy, live.hunt.organiser, live.hunt.title), { stars } = sector;
  const at = new Map(stars.map((s) => [spot(s), s]));
  /** Whoever is playing. A guest who is already in this hunt stays in it, even if a wallet was connected since. */
  const here = (who: Signer) => first.crew.some((p) => p.address === who.publicKey());
  let key = !here(player()) && hasGuest() && here(guest()) ? guest() : player(), address = key.publicKey();
  let gone = ruledOut(key, chain.contract, id);
  const playAs = (who: Signer) => ((key = who), (address = who.publicKey()), (gone = ruledOut(who, chain.contract, id)));
  const filter: Facts = {};
  let error = "", note = "", receipt: Receipt | null = null, landed = false, found = false, aboard = false;

  stayAwake();
  helm.chart(sector);
  const { sea } = helm;
  sea.home();
  stage.onPick = (i) => void stage.flyTo(i);

  const clock = h("span.clock"), page = new Sheet(helm), sheet = page.el;
  root.append(h("p.hunt__bar", {}, h("strong", {}, live.hunt.title), clock), sheet);

  const me = () => live.crew.find((p) => p.address === address);
  const over = () => now() >= live.hunt.endsAt;
  const step = () => (over() ? "over" : !me() || !aboard ? "join" : !me()!.home ? "settle" : landed ? "landed" : me()!.place ? "won" : live.hunt.finders >= live.hunt.places ? "full" : "hunt");
  const fail = (e: unknown) => ((error = plain(e)), draw());
  let learning: (() => HTMLElement[]) | null = null, meet: Meeting | null = null;
  /** Whether a wallet has taken over the account this browser plays as. */
  let handed = false;
  if (!key.asks && handedOver()) void chain.keys([address]).then(([k]) => (handed = k?.own === false), () => {});
  /** Whoever showed the code that brought them here, until they have met. */
  const host = () => (scanned ? live.crew.find((p) => p.address === inviter(scanned) && p.address !== address) : undefined);
  const proof = () => receipt && written(chain, receipt);
  /** What this page has seen itself do here. */
  const did: Partial<Hunter> = {};
  const know = (s: Snapshot, more: Partial<Hunter> = {}) => (live = { ...s, crew: caughtUp(s.crew, address, Object.assign(did, more)) });

  // --- Coming aboard: on the title, over the sunrise ---

  function title() {
    const { hunt } = live, front = $("opening"), name = h("input.f", { type: "text", maxLength: MAX_NICKNAME, placeholder: "Your nickname", ariaLabel: "Your nickname", autocomplete: "off", required: true, value: nickname() });
    const go = h("button.contact-button.opening__start-button", {}, key.asks || !canHaveWallet() ? "Come aboard" : "Play as a guest"), wrong = h("p.err", { role: "alert" });
    const enter = (e: Event) => {
      e.preventDefault();
      if (go.disabled) return;
      const called = tidyNickname(name.value);
      wrong.textContent = nicknamed(called) ? "" : "Write your nickname in English letters or numbers.";
      if (wrong.textContent) return name.focus();
      name.value = called;
      void busy(go, "Calling Stellar", async (say) => {
        playAs(await account(chain, say, key));
        say("Joining the hunt");
        receipt = await chain.join(key, id, called).catch((e) => {
          if (e instanceof Refusal && e.code === 9) return null; // joined in another tab
          throw e;
        });
        if (receipt) keepStep(key, chain.contract, id, "join", receipt), know(live, { nickname: called, joinedAt: Math.floor(now()) });
        keepNickname(called);
        await feed.look();
        await rise();
      }, (e) => (wrong.textContent = plain(e)));
    };
    /** Goes on as someone else, who may already be aboard. */
    const swap = (who: Signer) => {
      playAs(who);
      if (me()) void rise();
      else keepNickname(tidyNickname(name.value)), title();
    };
    const other = key.asks ? h("button.log__link", { type: "button", onclick: () => swap(guest()) }, "Play as a guest instead")
      : canHaveWallet() && h("button.log__link", { type: "button", onclick: () => void connect().then((chosen) => chosen && swap(player())) }, "Connect a wallet");
    front.querySelector(".opening__line")!.textContent = "A star hunt";
    front.querySelector(".opening__subtitle")!.replaceChildren(h("b", {}, hunt.title), hunt.prize ? `Find the hidden star and win ${xlm(hunt.prize)} of test money.` : `The first ${plural(hunt.places, "finder")} win.`, pieces(hunt.clue) ? " Nobody gets the whole clue: meet people to swap pieces of it." : "");
    front.querySelector(".opening__start")!.replaceWith(h("form.opening__start.aboard", { onsubmit: enter }, name, h("div.aboard__ways", {}, go, other), wrong,
      h("small", {}, key.asks ? `You are playing with your wallet, ${short(address)}. It will ask you to approve each step. ` : `No wallet needed: this makes you a Stellar account on the test network. `, "Your nickname will be public, so don't use your full name."),
      hunt.minStars > 0 && h("small", {}, `This hunt is for explorers who already hold ${plural(hunt.minStars, "certificate")}. `, h("a", { href: "#" }, "Claim a star")),
      host() && h("small", {}, `${host()!.nickname} wants to join your stars. Come aboard and claim one first.`),
      !store.lasts() && h("small", {}, "This browser is set to keep nothing, so leave this page open until the hunt is over.")));
    front.classList.add("opening--ready");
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
      return [proof(), h("h2", {}, "First, choose a home star."), h("p", {}, "Tap any star to fly there. The one you claim is yours for good, with this event's name on its certificate, and your ship docks there on the big screen."), h("div.row", {}, surprise)];
    }
    const claim = button("Make it mine", {
      onclick: () => void busy(claim, "Writing your name on it", async () => {
        error = "";
        receipt = await ignite(stage, () => chain.settle(key, id, s));
        keepStep(key, chain.contract, id, "settle", receipt);
        know(live, { home: { x: s.x, y: s.y }, settledAt: Math.floor(now()) });
        landed = true;
        await Promise.all([feed.look(), page.clear(3.2)]);
      }, fail).finally(draw),
    });
    const next = link("Another", () => void another().catch(fail));
    return [proof(), about(s), h("div.row", {}, claim, next, link("Back to the stars", () => void back()))];
  }
  /** A nice one that is still free: with worlds, and rarer than most. */
  async function another() {
    error = "";
    const nice = stars.filter((s) => s.planets.length > 2 && s.star.cls < 6);
    const few = Array.from({ length: 12 }, () => nice[Math.floor(Math.random() * nice.length)]);
    const used = await chain.claimed(few);
    await visit(few.find((s) => !used.has(spot(s))) ?? few[0]);
  }

  /** Their star: a moment of its own. */
  const moment = () => [
    h("p.moment", {}, "Your home star"),
    h("h2", {}, `${at.get(spot(me()!.home!))!.name} is yours, for good.`),
    proof(), mine(),
    h("div.row", {}, button("Now find the hidden star", { onclick: () => ((landed = false), (receipt = null), void back()) }), greeting()),
  ];

  // --- A shared clue ---

  /** What they can see of a shared clue; null when everyone was given all of it. */
  const held = () => hand(live, address, now());
  /** Someone with a piece they need. It stays the same person until that is done,
   *  so that nobody is sent chasing a new name every few seconds. */
  let seeking = "";
  function seek(): Hunter | undefined {
    const mine = me();
    if (!mine?.home) return;
    const all = helpers(live, mine as Hunter & { home: Place }, sector.centre, now()), found = all.find((p) => p.address === seeking) ?? all[0];
    seeking = found?.address ?? "";
    return found;
  }
  /** The clue, as far as they know it. */
  function told(brief = false): (HTMLElement | false | undefined)[] {
    const hints = live.hints.slice(brief ? -1 : 0).map((t) => h("p.hint", {}, t.text)), mine = held();
    if (!mine) return [h("p.clue", {}, live.hunt.clue), ...hints];
    const known = h("p.clue", {}, mine.pieces.filter(Boolean).join(" ")), missing = mine.have < mine.pieces.length, other = missing && !brief && seek();
    const opening = openings(live.hunt, mine.pieces.length)[0];
    return [
      progress(mine), known, ...hints,
      missing && !brief && h("div.quest", {}, h("p", {}, ...(other ? [h("strong", {}, other.nickname), " holds a piece you need."] : ["Nobody else here has a piece you need yet."])), greeting(true),
        now() < opening && h("small", {}, `Pieces open to everyone from ${clockAt(live.hunt, opening)} on the clock.`)),
    ];
  }

  // --- Meeting people ---

  /** The way to the code, or straight to whoever is waiting. */
  const greeting = (matters = false) => {
    const waiting = host(), label = waiting ? `Meet ${waiting.nickname}` : "Meet someone";
    return live.crew.length > 1 && (matters ? button(label, { onclick: () => (click(), void greet()) }) : link(label, () => void greet()));
  };
  /** Whether meeting people is still the way to the rest of the clue. */
  const partial = () => {
    const mine = held();
    return !!mine && mine.have < mine.pieces.length;
  };
  async function greet() {
    const code = host() ? scanned : undefined;
    scanned = "";
    landed = false;
    receipt = null;
    if (helm.at) await helm.map();
    meet = meeting({
      chain, key, hunt: id, centre: sector.centre, live: () => live, me: () => me() as Hunter & { home: Place },
      called: (s) => at.get(spot(s))?.name ?? galaxy.systemAt(s.x, s.y)!.name,
      done: async (star, r) => {
        keepStep(key, chain.contract, id, "meet", r);
        know(live, { met: andMet(me()!.met, star) });
        await feed.look();
      },
      clue: {
        held, seek,
        brings: (friend) => brought(live, me()!, friend, now()),
        wanted: () => step() === "hunt",
      },
      look: (two) => (sea.light(two), sea.frame(two, 1.9)),
      redraw: draw,
      leave: () => (part(), sea.home(), draw()),
    }, code);
    sheet.scrollTop = 0;
    draw();
  }
  function part() {
    meet?.close();
    meet = null;
  }

  const fitting = () => matching(stars, filter);
  const chosen = () => FACTS.some((f) => filter[f] !== undefined);
  function hunt() {
    const matches = fitting(), left = matches.filter((s) => !gone.has(spot(s))), set = chosen(), few = set && left.length <= MANY;
    sea.light(set ? (few ? left : matches) : null);
    const s = helm.at;
    if (!s)
      return [
        proof(), ...told(), chips(), note && h("p.note", {}, note),
        h("p.count", {}, set ? (left.length ? h("strong", {}, plural(left.length, "star fits", "stars fit")) : h("strong", {}, "No star fits.")) : "Match the clue, and the stars that fit will light up.",
          !!set && !!left.length && (few ? button("Fly there", { onclick: () => void visit(left[0]) }) : " Add another fact.")),
        !partial() && live.crew.length > 1 && h("div.row", {}, greeting()),
      ];
    const searched = gone.has(spot(s)), others = left.filter((o) => o !== s);
    const next = others.length > 0 && few && (searched ? button(`Next star · ${others.length} left`, { onclick: () => void visit(nearest(others, s)) }) : link(`Next of ${others.length + 1}`, () => void visit(others[(left.indexOf(s) + 1) % others.length])));
    const search = !searched && button(found ? "Try again" : "Search this system", { onclick: () => void busy(search as HTMLButtonElement, "Searching", (say) => look(s, say), fail).finally(draw) });
    return [
      ...told(true),
      about(s), note && h("p.note", {}, note),
      h("div.row", {}, search, next, link("Back to the stars", () => void back())),
    ];
  }
  async function look(s: System, say: (doing: string) => void) {
    error = note = "";
    const { organiser, title, endsAt, lock } = live.hunt, terms = { organiser, title, endsAt };
    const [open] = await Promise.all([opens(terms, lock, s.x, s.y), sleep(500)]);
    if (!open) {
      gone.add(spot(s));
      ruleOut(key, chain.contract, id, gone);
      note = `Nothing here. ${s.name} is ruled out.`;
      return;
    }
    found = true;
    say("You found it! Telling Stellar");
    const secret = await keyAt(terms, s.x, s.y);
    const { prize } = live.hunt;
    const solved = await ignite(stage, () => chain.solve(key, id, sign(secret, chain.contract, id, address)), ({ place }) => {
      const rank = place === 1 ? "First to find it" : `${nth(place)} place`;
      return prize ? { big: xlm(prize), small: rank } : { big: "Found it", small: rank };
    });
    receipt = solved;
    keepStep(key, chain.contract, id, "solve", solved);
    know(live, { place: solved.place, solvedAt: Math.floor(now()) });
    stage.sweep(8.5);
    await Promise.all([feed.look(), page.clear(8)]);
  }

  function chips() {
    const box = h("div.chips");
    const set = (fact: Fact, value: unknown) => {
      if (value === undefined) delete filter[fact];
      else (filter as any)[fact] = value;
      receipt = null;
      note = "";
      click();
      draw();
      const left = fitting();
      if (left.length && left.length <= MANY) sea.frame(left);
      else sea.home();
    };
    const cycle = (fact: Fact, label: (v: any) => string, values: any[]) => {
      const v = filter[fact];
      const el = h("select", {
        ariaLabel: label(undefined), className: v === undefined ? "" : "on",
        onchange: () => set(fact, values[Number(el.value)]),
      }, h("option", { value: "-1" }, label(undefined)), ...values.map((x, i) => h("option", { value: String(i), selected: x === v }, label(x))));
      box.append(el);
    };
    const some = (one: string, any: string) => (n: number | undefined) => (n === undefined ? any : n === 0 ? `No ${one}s` : plural(n, one));
    cycle("worlds", some("world", "Worlds"), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
    cycle("living", (n) => (n === undefined ? "Life" : n === 0 ? "No life" : `Life on ${n}`), [0, 1, 2, 3]);
    cycle("ringed", (n) => (n === undefined ? "Rings" : n === 0 ? "No rings" : `Rings on ${n}`), [0, 1, 2, 3, 4]);
    cycle("comet", (v) => (v === undefined ? "Comet" : v ? "A comet" : "No comet"), [true, false]);
    cycle("belt", (v) => (v === undefined ? "Belt" : v ? "Asteroid belt" : "No belt"), [true, false]);
    cycle("initial", (v) => (v === undefined ? "Name" : `Name: ${v}…`), [..."BCDGKLMNPQRSTVXYZ"]);
    return h("div.match", {}, colours(galaxy, { chosen: filter.cls, pick: (c) => set("cls", c === filter.cls ? undefined : c) }), box);
  }

  function won() {
    sea.light(null);
    const p = me()!;
    return [
      h("p.moment", {}, p.place === 1 ? "First to find it" : `${nth(p.place)} place`),
      h("h2", {}, "You found the hidden star."),
      h("p", {}, live.hunt.prize ? `${xlm(live.hunt.prize)} is already in your account.` : "Your place is on Stellar for good.", live.hunt.finders < live.hunt.places ? " Keep it secret: others are still looking." : " That was the last prize."),
      proof(), h("div.row", {}, learn(), greeting(), helm.at && link("Back to the stars", () => void back())), mine(),
    ];
  }
  const full = () => [h("h2", {}, "Every prize has been won."), h("p", {}, "There is still time to meet people. Every meeting adds a line to the constellation on the big screen."), h("div.row", {}, learn(), greeting(), helm.at && link("Back to the stars", () => void back())), mine()];
  /** While others are still looking, or afterwards: what it all meant. */
  const learn = () => button("What did you just do?", {
    onclick: () => {
      const home = me()?.home, end = () => ((learning = null), draw());
      learning = lesson(chain, live, address, home ? at.get(spot(home))!.name : null, !!me()?.met.length, trail(key, chain.contract, id), key.asks, draw, end);
      draw();
      sheet.scrollTop = 0;
    },
  });

  function ended() {
    const homes = homesOf(live.crew, sector.centre), { bright, faint } = drawing(live.crew, sector.centre), friends = me()?.met.length;
    sea.light(homes);
    sea.join(bright, faint);
    sea.frame(homes, 1.45);
    const r = live.revealed && at.get(spot(live.revealed)), winners = finders(live.crew), home = me()?.home;
    return [
      h("h2", {}, "The hunt is over."),
      h("p", {}, winners.length ? `Found by ${winners.map((p) => p.nickname).join(", ")}.` : "Nobody found it this time."),
      r ? h("p", {}, "It was hidden at ", h("strong", {}, r.name), ". ", verdict) : h("p.small", {}, "The organiser has not revealed the star yet."),
      homes.length > 1 && h("p", {}, faint.length || friends ? "Bright lines join the people who met. Together they make your own constellation." : "The lines join the stars you all claimed: your own constellation."),
      !!friends && h("p", {}, `You met ${plural(friends, "person", "people")} here.`),
      me() && h("div.row", {}, learn()),
      home && mine(),
      home && !key.asks && !handed && h("p", {}, "This star belongs to an account whose key lives only in this browser. Hand it to your own wallet to keep it. ", link("Keep your account", () => void keep(chain).then((done) => done && location.reload()))),
      h("div.row", {}, h("a", { href: home ? `#${spot(home)}` : "#" }, home ? "Explore from your star" : "Explore Yonder"), h("a", { href: "#/daily" }, "Play today's Daily Star"), h("a", { href: `#/report/${id}` }, "The event's report")),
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

  const certificate = new Certificate(chain);
  const mine = () => {
    const home = me()?.home;
    return home ? certificate.of(at.get(spot(home))!) : null;
  };

  // --- Moving about ---

  async function visit(s: System) {
    note = error = "";
    receipt = null;
    await helm.hop(s, true, draw);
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
  // --- Drawing ---

  let shown = "", leaving = false;
  function draw() {
    const now = step();
    if (now === "join") return; // the title is showing
    if (now === "over" && helm.at) {
      if (leaving) return;
      leaving = true;
      return void helm.map().finally(() => ((leaving = false), draw()));
    }
    shown = now;
    if (now === "over" || now === "settle") part();
    const parts = meet ? meet.draw() : learning && now !== "settle" ? learning() : { settle, landed: moment, hunt, won, full, over: ended }[now]();
    sheet.replaceChildren(...[...parts, error && h("p.err", { role: "alert" }, error)].filter((p) => p instanceof HTMLElement));
    sheet.dataset.stage = meet ? "meet" : learning ? "lesson" : now;
    const home = me()?.home, met = live.crew.filter((p) => p.home && me()?.met.some((s) => spot(s) === spot(p.home!))), facing = meet?.facing();
    if (home && now !== "over") sea.join(met.map((p) => [home, p.home!]));
    sea.tag(now === "over" ? live.crew.filter((p) => p.home).map((p) => ({ star: p.home!, el: name(p.nickname, p.address === address) })) : home ? [{ star: home, el: name("Home", true) }, ...[...met, facing].filter((p, i, all) => p?.home && all.indexOf(p) === i).map((p) => ({ star: p!.home!, el: name(p!.nickname, false) }))] : []);
  }
  sea.onpick = (s) => {
    const now = step();
    click();
    if (meet) return;
    if (now === "settle") {
      error = "";
      void chain.claimed([s]).then((c) => (c.size ? ((error = `${s.name} is already claimed. Pick another.`), draw()) : visit(s)), fail);
    } else if (now === "hunt" && !found && chosen() && matching([s], filter).length) void visit(s);
  };

  const state = () => JSON.stringify([step(), live.hints.length, me()?.home, me()?.place, me()?.met, meet && live.crew.filter((p) => p.home).length, live.revealed, live.crew.length > 1, handed, step() === "over" && live.crew.length, held()?.have, held() && now() < openings(live.hunt, 2)[0], step() === "hunt" && seek()?.address]);
  let before = state();
  const changed = () => {
    if (state() === before || sheet.querySelector(".busy")) return;
    before = state();
    if (shown || step() === "over") sheet.hidden || draw();
  };
  const feed = follow(chain, id, 4000, (s) => {
    know(s);
    if (s.revealed) void verify(s.revealed);
    changed();
  }, (lost) => root.classList.toggle("lost", lost));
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
    if (host() && me()?.home && !over()) void greet();
    else draw();
  }
  if (me() || over()) await straightIn();
  else title();
}

const name = (text: string, me: boolean) => h("span.name", { className: me ? "name me" : "name" }, h("b", {}, text));
const nearest = (stars: System[], to: Place) =>
  stars.reduce((a, b) => (Math.hypot(b.x - to.x, b.y - to.y) < Math.hypot(a.x - to.x, a.y - to.y) ? b : a));
