// A player's page, made for a phone: come aboard, choose a home star, then
// work out the clue and find the hidden star.
import { FACTS, factsOf, matching } from "yonder-kit/clue";
import type { Fact, Facts } from "yonder-kit/clue";
import type { System } from "yonder-kit/galaxy";
import { keyAt, opens, sign } from "yonder-kit/hunt";
import type { Place, Receipt, Snapshot } from "./chain.ts";
import { plain, Refusal, spot } from "./chain.ts";
import type { World } from "./live.ts";
import { constellation, finders } from "./crew.ts";
import { follow, patch } from "./live.ts";
import { portrait } from "./portrait.ts";
import { guest, ruledOut, ruleOut } from "./session.ts";
import { Sky } from "./sky.ts";
import { busy, clockText, h, now, nth, plural, xlm } from "./ui.ts";

const CLASS_NAMES = ["Blue giant", "Blue-white", "White", "Yellow-white", "Yellow dwarf", "Orange dwarf", "Red dwarf"];
/** Lighting up more stars than this says nothing. */
const MANY = 400;

export async function play(root: HTMLElement, { chain, galaxy }: World, id: number) {
  const first = await chain.snapshot(id);
  if (!first) throw new Refusal(3);
  let live: Snapshot = first;
  const sector = await patch(galaxy, live.hunt.organiser, live.hunt.title), { stars } = sector;
  const at = new Map(stars.map((s) => [spot(s), s]));
  const key = guest(), address = key.publicKey();
  const gone = ruledOut(chain.contract, id);
  const filter: Facts = {};
  let taken = new Set<string>(), chosen: System | null = null, found = false, error = "", note = "", receipt: Receipt | null = null, joining = false, landed = false, open = false;

  const view = h("div.sky"), clock = h("span.clock"), sheet = h("section.sheet", { ariaLive: "polite" });
  root.append(view, h("header.bar", {}, h("strong", {}, live.hunt.title), clock), sheet);
  const sky = new Sky(view, sector);
  sky.home();
  const watch = new ResizeObserver(() => sky.inset(sheet.offsetHeight));
  watch.observe(sheet);

  const me = () => live.crew.find((p) => p.address === address);
  const over = () => now() >= live.hunt.endsAt;
  const stage = () => (over() ? "over" : !me() ? "join" : !me()!.home ? "settle" : landed ? "landed" : me()!.place ? "won" : live.hunt.finders >= live.hunt.places ? "full" : "hunt");
  const fail = (e: unknown) => ((error = plain(e)), draw());
  const proof = () => receipt && h("p.proof", {}, `Written to Stellar in ${receipt.seconds.toFixed(1)} seconds. `, chain.link(receipt) && h("a", { href: chain.link(receipt), target: "_blank", rel: "noopener" }, "See it"));

  // --- Stages ---

  function join() {
    const name = h("input", { type: "text", maxLength: 20, placeholder: "Your nickname", ariaLabel: "Your nickname", autocomplete: "off", required: true, value: note });
    const go = h("button.primary", {}, "Come aboard");
    const enter = (e: Event) => {
      e.preventDefault();
      if (joining) return;
      note = name.value.trim();
      error = "";
      joining = true;
      void busy(go, "Making your Stellar account", async (say) => {
        await chain.fund(address);
        say("Joining the hunt");
        receipt = await chain.join(key, id, note).catch((e) => {
          if (e instanceof Refusal && e.code === 9) return null; // joined in another tab
          throw e;
        });
        await feed.look();
        note = "";
      }, fail).finally(() => ((joining = false), draw()));
    };
    return [
      h("h2", {}, "A star is hidden here."),
      h("p", {}, live.hunt.prize ? `Find it and win ${xlm(live.hunt.prize)} of test money. ${plural(live.hunt.places, "prize")} to win.` : `The first ${plural(live.hunt.places, "finder")} win.`),
      h("form.row", { onsubmit: enter }, name, go),
      h("p.small", {}, "You need no wallet: this makes you a Stellar account on the test network. Your nickname will be public, so don't use your full name."),
    ];
  }

  function settle() {
    sky.light(null);
    const s = chosen;
    const claim = h("button.primary", {
      onclick: () => busy(claim, "Writing your name on it", async () => {
        error = "";
        receipt = await chain.claim(key, s!);
        await feed.look();
        landed = true;
      }, async (e) => {
        if (e instanceof Refusal && e.code === 2) taken.add(spot(s!)), (chosen = null);
        fail(e);
      }).finally(draw),
    }, "Make it mine");
    const surprise = h("button", {
      onclick: () => busy(surprise, "Looking", async () => {
        error = "";
        // A nice one: with worlds, and rarer than most.
        const nice = stars.filter((s) => s.planets.length > 2 && s.star.cls < 6 && !taken.has(spot(s)));
        const few = Array.from({ length: 12 }, () => nice[Math.floor(Math.random() * nice.length)]);
        const used = await chain.claimed(few);
        choose(few.find((s) => !used.has(spot(s))) ?? few[0]);
      }, fail),
    }, s ? "Another" : "Pick one for me");
    return s
      ? [proof(), card(s), h("div.row", {}, claim, surprise)]
      : [proof(), h("h2", {}, "First, choose a home star."), h("p", {}, "Tap any star. It will be yours for good, with a certificate, and your ship docks there on the big screen."), h("div.row", {}, surprise)];
  }

  /** Their first star: a moment of its own. */
  function moment() {
    const home = at.get(spot(me()!.home!))!;
    sky.fly(home, 42);
    return [
      h("p.moment", {}, "Your first star"),
      h("h2", {}, `${home.name} is yours, for good.`),
      proof(), mine(),
      h("button.primary", { onclick: () => ((landed = false), (chosen = null), (receipt = null), sky.home(), draw()) }, "Now find the hidden star"),
    ];
  }

  function hunt() {
    const matches = matching(stars, filter), left = matches.filter((s) => !gone.has(spot(s)));
    const set = FACTS.some((f) => filter[f] !== undefined), few = set && left.length <= MANY;
    sky.light(set ? (few ? left : matches) : null);
    if (chosen && !left.includes(chosen) && !found) chosen = null;
    const s = chosen;
    const step = (by: number) => choose(left[(left.indexOf(s!) + by + left.length) % left.length]);
    const check = h("button.primary", {
      onclick: () => busy(check, "Searching the system", async (say) => {
        error = note = "";
        const h0 = live.hunt, star = s!;
        if (!(await opens({ organiser: h0.organiser, title: h0.title, endsAt: h0.endsAt }, h0.lock, star.x, star.y))) {
          gone.add(spot(star));
          ruleOut(chain.contract, id, gone);
          note = `Not ${star.name}. Ruled out.`;
          const rest = matching(stars, filter).filter((s) => !gone.has(spot(s)));
          if (rest.length && rest.length <= MANY) choose(nearest(rest, star));
          else chosen = null;
          return;
        }
        found = true;
        say("You found it! Telling Stellar");
        const secret = await keyAt({ organiser: h0.organiser, title: h0.title, endsAt: h0.endsAt }, star.x, star.y);
        receipt = await chain.solve(key, id, sign(secret, chain.contract, id, address));
        await feed.look();
      }, fail).finally(draw),
    }, found ? "Try again" : "Is it here?");
    return [
      proof(),
      h("p.clue", {}, live.hunt.clue),
      ...live.hints.map((t) => h("p.hint", {}, t.text)),
      s && !open ? h("button.quiet", { onclick: () => ((open = true), draw()) }, `Looking for: ${told()}`) : chips(),
      note && h("p.note", {}, note),
      s
        ? h("div", {}, card(s), h("div.row", {}, check, left.length > 1 && h("button", { onclick: () => step(1) }, `Next of ${left.length}`)))
        : h("p.count", {}, set ? (left.length ? h("strong", {}, plural(left.length, "star fits", "stars fit")) : h("strong", {}, "No star fits.")) : "Match the clue. Stars that fit will light up.",
            !!set && !!left.length && (few ? h("button", { onclick: () => choose(left[0]) }, "Visit them") : " Add another fact.")),
    ];
  }

  const told = () => {
    const names = { cls: () => CLASS_NAMES[filter.cls!].toLowerCase(), worlds: () => plural(filter.worlds!, "world"), living: () => `life on ${filter.living}`, ringed: () => `rings on ${filter.ringed}`, comet: () => (filter.comet ? "comet" : "no comet"), belt: () => (filter.belt ? "asteroid belt" : "no belt"), initial: () => `${filter.initial}…` };
    return FACTS.filter((f) => filter[f] !== undefined).map((f) => names[f]()).join(", ");
  };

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
          chosen = null;
          receipt = null;
          note = "";
          draw();
          const left = matching(stars, filter);
          if (left.length && left.length <= MANY) sky.frame(left);
          else sky.home();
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

  function card(s: System) {
    const f = factsOf(s);
    return h("article.card", {}, portrait(s),
      h("h3", {}, s.name, h("span", { className: `rarity ${s.star.rarity.toLowerCase()}` }, s.star.rarity)),
      h("p", {}, [`${s.star.spectral} ${s.star.kind}`, plural(f.worlds, "world"), f.living && `life on ${f.living}`, f.ringed && `rings on ${f.ringed}`, f.comet && "comet", f.belt && "asteroid belt"].filter(Boolean).join(" · ")));
  }

  function won() {
    sky.light(null);
    const p = me()!;
    return [
      h("h2", {}, p.place === 1 ? "You found it first!" : `You found it! ${nth(p.place)} place.`),
      h("p", {}, live.hunt.prize ? `${xlm(live.hunt.prize)} is already in your account.` : "Your place is on Stellar for good.", " Keep the star secret: others are still looking."),
      proof(), mine(),
    ];
  }
  const full = () => [h("h2", {}, "Every prize has been won."), h("p", {}, "Watch the big screen for the constellation you all made."), mine()];

  function ended() {
    const homes = live.crew.flatMap((p) => p.home ?? []);
    sky.light(homes);
    sky.join(constellation(homes));
    sky.frame(homes);
    const r = live.revealed && at.get(spot(live.revealed));
    const winners = finders(live.crew);
    return [
      h("h2", {}, "The hunt is over."),
      h("p", {}, winners.length ? `Found by ${winners.map((p) => p.nickname).join(", ")}.` : "Nobody found it this time."),
      r ? h("p", {}, "It was hidden at ", h("strong", {}, r.name), ". ", verdict) : h("p.small", {}, "The organiser has not revealed the star yet."),
      me() && mine(),
      h("p", {}, "These lines join the stars you all claimed: your own constellation."),
    ];
  }
  const verdict = h("span");
  let verified = "";
  async function verify(r: Place) {
    if (verified === spot(r)) return;
    verified = spot(r);
    const { organiser, title, endsAt, lock } = live.hunt;
    const fair = await opens({ organiser, title, endsAt }, lock, r.x, r.y);
    verdict.className = fair ? "good" : "bad";
    verdict.textContent = fair ? "Checked by your browser: this star opens the lock." : "Warning: this star does not open the lock.";
  }

  const picture = h("div.certificate");
  let pictured = "";
  function mine() {
    const home = me()?.home;
    if (!home) return null;
    if (pictured !== spot(home)) {
      pictured = spot(home);
      picture.replaceChildren(h("p", {}, "Your star is ", h("strong", {}, at.get(spot(home))?.name ?? spot(home)), "."));
      void chain.certificate(home).then((src) => src && picture.append(h("img", { src, alt: "Your certificate of discovery" })), () => (pictured = ""));
    }
    return picture;
  }

  // --- Drawing ---

  function choose(s: System) {
    chosen = s;
    receipt = null;
    open = false;
    sky.fly(s, 60);
    draw();
  }
  const ring = h("i.ring");
  let shown = "";
  function draw() {
    const now = stage();
    if (shown === "join" && now === "join" && joining) return; // don't disturb typing or progress
    shown = now;
    const parts = { join, settle, landed: moment, hunt, won, full, over: ended }[now]();
    sheet.replaceChildren(...[...parts, error && h("p.error", { role: "alert" }, error)].filter((p): p is HTMLElement => !!p));
    sheet.dataset.stage = now;
    const home = me()?.home;
    sky.tag([
      ...(chosen && (now === "settle" || now === "hunt") ? [{ star: chosen, el: ring }] : []),
      ...(now === "over" ? live.crew.filter((p) => p.home).map((p) => ({ star: p.home!, el: name(p.nickname, p.address === address) })) : home ? [{ star: home, el: name("Home", true) }] : []),
    ]);
  }
  sky.onpick = (s) => {
    const now = stage();
    if (now === "settle") {
      error = "";
      void chain.claimed([s]).then((c) => (c.size ? ((error = `${s.name} is already claimed. Pick another.`), draw()) : choose(s)), fail);
    } else if (now === "hunt" && !found) {
      if (FACTS.some((f) => filter[f] !== undefined) && matching([s], filter).length) (note = ""), choose(s);
    }
  };

  const state = () => JSON.stringify([stage(), live.hints.length, me()?.home, me()?.place, live.revealed, stage() === "over" && live.crew.length]);
  let before = state();
  const feed = follow(chain, id, 4000, (s) => {
    live = s;
    if (s.revealed) void verify(s.revealed);
    if (state() !== before && !sheet.querySelector(".busy")) (before = state()), draw();
  });
  const tick = setInterval(() => {
    clock.textContent = over() ? "Finished" : clockText(live.hunt.endsAt - now());
    if (state() !== before && !sheet.querySelector(".busy")) (before = state()), draw();
  }, 500);
  if (live.revealed) void verify(live.revealed);
  draw();
  return () => (feed.stop(), clearInterval(tick), watch.disconnect(), sky.destroy());
}

const name = (text: string, me: boolean) => h("span.name", { className: me ? "name me" : "name" }, h("b", {}, text));
const nearest = (stars: System[], to: Place) =>
  stars.reduce((a, b) => (Math.hypot(b.x - to.x, b.y - to.y) < Math.hypot(a.x - to.x, a.y - to.y) ? b : a));
