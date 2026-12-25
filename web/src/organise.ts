// The organiser's page: hide a prize, then run the room.
import QRCode from "qrcode";
import { clue, difficulty, FACTS, matching, nextHint, patchFor, pieces, say, sentence, share, suggest } from "yonder-kit/clue";
import type { Fact } from "yonder-kit/clue";
import type { System } from "yonder-kit/galaxy";
import { lockFor } from "yonder-kit/hunt";
import type { Snapshot } from "./chain.ts";
import { plain, Refusal, spot } from "./chain.ts";
import { now } from "./clock.ts";
import { XLM } from "./config.ts";
import type { Helm } from "./helm.ts";
import { results } from "./crew.ts";
import { stayAwake } from "./device.ts";
import { follow } from "./follow.ts";
import { clockAt, openings } from "./pieces.ts";
import { pageUrl, patch } from "./live.ts";
import { saveSheet } from "./report.ts";
import { connect } from "./connect.ts";
import { account, keepOpened, keepSecret, openedHunts, organiser, organiserOf, secretOf, useWallet } from "./session.ts";
import { $ } from "./show.ts";
import { store } from "./store.ts";
import { MAX_TITLE, tidy, titled } from "./words.ts";
import { copyLink, link as plainLink } from "./sheet.ts";
import { busy, clockText, dayText, h, nth, plural, short, xlm } from "./ui.ts";
import { canHaveWallet, WALLET } from "./wallet.ts";

const FACT_NAMES: Record<Fact, string> = { cls: "Kind of star", worlds: "How many worlds", living: "Worlds with life", ringed: "Rings", comet: "Comet", belt: "Asteroid belt", initial: "First letter" };

/** A new account holds 10,000 test XLM. Some of it goes on fees. */
const MOST_PRIZES = 9000;
/** The contract keeps this many hints for a hunt. */
const MOST_HINTS = 10;
/** A shared clue has this many pieces unless the host changes it, and never fewer than the least. */
const PIECES = 5, LEAST = 3;
const QUIET = "Can't reach Stellar from here. Still trying.";

/** Keeps the star in the middle of what the panel leaves free. */
function beside(helm: Helm, panel: HTMLElement) {
  const fit = () => {
    const { top, right } = panel.getBoundingClientRect(), wide = innerWidth > 1000;
    helm.stage.setPanel(wide ? right : 0);
    helm.stage.setFloor(wide ? 0 : innerHeight - top);
  };
  new ResizeObserver(fit).observe(panel);
  addEventListener("resize", fit);
  helm.stage.onPick = (i) => void helm.stage.flyTo(i);
}

export async function organise(root: HTMLElement, helm: Helm) {
  const { chain, galaxy } = helm;
  if (!store.lasts()) throw new Refusal(0, "This browser is set to keep nothing, so it could not run your hunt once it is open. Let this site keep data, or use another browser.");
  helm.leaveTitle();
  let key = organiser(), address = key.publicKey();
  let stars: System[] = [], star: System, said = new Set<Fact>(), sky = Promise.resolve();

  const field = (label: string, input: HTMLElement, help = "") => h("label.f", {}, h("span", {}, label), input, help && h("small", {}, help));
  const title = h("input.f", { type: "text", maxLength: MAX_TITLE, placeholder: "Stellar workshop, Chennai", required: true });
  const prize = h("input.f", { type: "number", min: "0", max: "1000", step: "1", value: "50", required: true });
  const places = h("input.f", { type: "number", min: "1", max: "100", value: "3", required: true });
  const minutes = h("input.f", { type: "number", min: "2", max: "1440", value: "10", required: true });
  const holders = h("input.f", { type: "number", min: "0", max: "100", value: "0", required: true });
  const listed = h("input", { type: "checkbox", checked: true });
  const shared = h("input", { type: "checkbox", onchange: () => (suggestClue(), draw()) });
  const hidden = h("div.hidden-star"), words = h("div.clue"), meter = h("p.meter"), facts = h("div.facts"), error = h("p.err", { role: "alert" });
  const create = h("button.contact-button", {}, "Open the hunt");

  /** Fair facts for the star, and more of them when they are to be shared out. */
  function suggestClue() {
    said = new Set(suggest(stars, star));
    while (shared.checked && said.size < PIECES) said.add(nextHint(stars, star, said)!);
  }
  function pick() {
    if (!stars.length) return; // the sky is still being worked out
    // A star with a story, whose clue leaves a fair number to search.
    for (let i = 0; i < 60; i++) {
      star = stars[Math.floor(Math.random() * stars.length)];
      if (star.planets.length < 2) continue;
      said = new Set(suggest(stars, star));
      if (difficulty(matching(stars, say(star, said)).length) === "about right") break;
    }
    suggestClue();
    draw();
    void helm.look(star);
  }

  function draw() {
    const n = matching(stars, say(star, said)).length, few = shared.checked && said.size < LEAST, level = shared.checked ? (few ? "too hard" : "about right") : said.size ? difficulty(n) : "too hard";
    hidden.replaceChildren(h("strong", {}, h("i", { style: `background:${star.star.color}` }), star.name), h("p", {}, `${star.star.spectral} ${star.star.kind} at ${spot(star)}. Don't show this to your players.`));
    if (shared.checked) words.replaceChildren(h("ul", {}, ...FACTS.filter((f) => said.has(f)).map((f) => h("li", {}, sentence(say(star, said), f)))));
    else words.textContent = clue(say(star, said)) || "Choose at least one fact.";
    meter.className = `meter ${level.replaceAll(" ", "-")}`;
    meter.textContent = few ? `Choose at least ${LEAST} facts to share out.` : shared.checked ? `${said.size} pieces. ${plural(n, "star fits", "stars fit")} them all.` : `${plural(n, "star fits", "stars fit")} this clue: ${level}.`;
    facts.replaceChildren(...FACTS.map((f) => h("label.fact", {}, h("input", {
      type: "checkbox", checked: said.has(f),
      onchange: (e: Event) => ((e.target as HTMLInputElement).checked ? said.add(f) : said.delete(f), draw()),
    }), FACT_NAMES[f])));
    create.disabled = !said.size || few || create.classList.contains("busy");
  }

  /** One after another, so that the last title typed is the one that counts. */
  const newSky = () => (sky = sky.then(async () => {
    ({ stars } = await patch(galaxy, address, tidy(title.value)));
    pick();
  }));
  title.addEventListener("change", () => ((title.value = tidy(title.value)), titled(title.value) && void newSky()));

  const submit = (e: Event) => {
    e.preventDefault();
    const name = (title.value = tidy(title.value)), total = Number(prize.value) * Number(places.value);
    const [wrong, where] = !titled(name) ? [`An event's name can have up to ${MAX_TITLE} English letters, numbers, spaces and - ' , ! ? : ( ).`, title]
      : total > MOST_PRIZES ? [`That is ${total.toLocaleString("en")} XLM in prizes. A test account holds about 10,000, so keep the total to ${MOST_PRIZES.toLocaleString("en")}.`, prize] : ["", null];
    error.textContent = wrong;
    if (where) return where.focus();
    void busy(create, "Preparing your account", async (tell) => {
      form.querySelectorAll("fieldset").forEach((f) => (f.disabled = true)); // nothing may change under a hunt that is being opened
      await sky;
      // The sky depends on the title, so make sure the star is in this one.
      const centre = await patchFor(address, name);
      if (Math.abs(star.x - centre.x) > 150 || Math.abs(star.y - centre.y) > 150) await newSky();
      const hidden = star, facts = [...said], write = shared.checked ? share : clue;
      if (key.asks) await account(chain, tell, key);
      else await chain.fund(address);
      tell("Locking the prizes in");
      const endsAt = Math.floor(now()) + Number(minutes.value) * 60;
      const lock = await lockFor({ organiser: address, title: name, endsAt }, hidden.x, hidden.y);
      const { id } = await chain.createHunt(key, {
        title: name, clue: write(say(hidden, facts)), lock, prize: BigInt(Number(prize.value)) * XLM, places: Number(places.value), endsAt, minStars: Number(holders.value), listed: listed.checked,
      });
      keepSecret(chain.contract, id, { star: { x: hidden.x, y: hidden.y }, said: facts });
      keepOpened(chain.contract, { id, title: name, endsAt });
      location.hash = `#/run/${id}`;
    }, (why) => (error.textContent = plain(why))).finally(() => form.querySelectorAll("fieldset").forEach((f) => (f.disabled = false)));
  };

  /** Whose money the prizes are. The patch of sky depends on it too. */
  const purse = h("div.purse");
  function pay() {
    key = organiser();
    address = key.publicKey();
    const change = (label: string, onclick: () => void) => h("button.log__link", { type: "button", onclick }, label);
    purse.replaceChildren(...(key.asks
      ? [h("p", {}, "The prizes come from your wallet, ", h("strong", {}, short(address)), `. ${WALLET} will ask you to approve this, and each hint you give.`), change("Use a test account instead", () => (useWallet(null), pay(), void newSky()))]
      : [h("p", {}, "The prizes come from a test account that this browser makes for you."), canHaveWallet() && change("Pay from your own wallet", () => void connect().then((chosen) => chosen && (pay(), void newSky())))].filter((p) => p !== false)));
  }
  pay();

  const mine = openedHunts(chain.contract).slice(-4).reverse();
  const form = h("form", { onsubmit: submit },
    h("fieldset", {}, h("legend", {}, "1 · Your event"), field("Its name", title, "It goes on every certificate earned there, with the date, and each name gets its own patch of the galaxy."),
      h("label.fact", {}, listed, "Show our constellation on the map of events")),
    h("fieldset", {}, h("legend", {}, "2 · The hidden star"), hidden, h("button.log__link", { type: "button", onclick: pick }, "Choose another star")),
    h("fieldset", {}, h("legend", {}, "3 · The clue"), words, meter, facts, h("small", {}, "Facts you leave out can be hints later."),
      h("label.fact", {}, shared, "Share the clue out, so people have to meet"),
      h("small", {}, "Each player gets one piece, and two people who meet see each other's. Best with five people or more. Nobody gets stuck: in the second half, the pieces open to everyone one by one.")),
    h("fieldset", {}, h("legend", {}, "4 · The prizes"), purse, h("div.grid", {},
      field("Test XLM for each winner", prize), field("How many winners", places), field("Minutes", minutes),
      field("Certificates needed to join", holders, "0 lets everyone in."))),
    error, create,
    h("small", {}, "Test network only: the money has no value. What you need to run this hunt stays in this browser, so keep using this computer."));
  const panel = h("section.panel", {},
    h("h1", {}, "Hide a star"),
    h("p", {}, "Everyone in the room makes their first Stellar transactions, then races to find the star you hide. When two people meet, they can join their stars, and your event's constellation shows who met whom. Nobody needs a wallet."),
    mine.length > 0 && h("section", {}, h("h2", {}, "Your hunts"), h("ul.mystars", {}, ...mine.map((m) =>
      h("li", {}, h("button", { onclick: () => (location.hash = `#/run/${m.id}`) }, h("b", {}, m.title), h("span", {}, now() < m.endsAt ? "Running now" : dayText(m.endsAt))))))),
    form);
  root.append(panel);
  beside(helm, panel);
  await newSky();
}

/** Waits for the wallet that opened a hunt, which only it can run. */
const reconnect = (root: HTMLElement, address: string) => new Promise<void>((again) => {
  $("opening").classList.add("opening--ready", "opening--gone");
  const card = h("div.sheet", {}, h("h2", {}, "Connect the wallet that opened this hunt"), h("p", {}, `It was opened by ${short(address)}, and only that account can give hints or end it.`),
    h("div.row", {}, h("button.contact-button", { onclick: () => void connect().then((chosen) => chosen && (card.remove(), again())) }, "Connect a wallet")));
  root.append(card);
});

/** The control room for a hunt this browser opened. */
export async function run(root: HTMLElement, helm: Helm, id: number) {
  const { chain, galaxy } = helm;
  const first = await chain.snapshot(id);
  if (!first) throw new Refusal(3);
  let live: Snapshot = first;
  const secret = secretOf(chain.contract, id);
  if (!secret) throw new Refusal(0, "This hunt was opened in another browser. Run it from there.");
  while (!organiserOf(live.hunt.organiser)) await reconnect(root, live.hunt.organiser);
  const key = organiserOf(live.hunt.organiser)!;
  const { stars } = await patch(galaxy, live.hunt.organiser, live.hunt.title);
  const star = galaxy.systemAt(secret.star.x, secret.star.y)!;
  const split = pieces(live.hunt.clue), opens = openings(live.hunt, split?.length ?? 0);
  const link = pageUrl(`play/${id}`), over = () => now() >= live.hunt.endsAt;

  const clock = h("strong.clock"), tally = h("p"), table = h("table"), told = h("div.told"), coming = h("div"), finish = h("div"), error = h("p.err", { role: "alert" });
  const fail = (e: unknown) => (error.textContent = plain(e));
  const custom = h("input.f", { type: "text", maxLength: 140, placeholder: "Or write your own hint", ariaLabel: "Your own hint" }), send = h("button.contact-button", {}, "Send");
  const give = (button: HTMLButtonElement, text: string, fact?: Fact) => busy(button, "Sending", async () => {
    error.textContent = "";
    await chain.hint(key, id, text);
    if (fact) secret.said.push(fact), keepSecret(chain.contract, id, secret);
    else custom.value = "";
    await feed.look();
  }, fail).then(draw);
  const own = h("form.row", { onsubmit: (e: Event) => (e.preventDefault(), !send.disabled && custom.value.trim() && void give(send, custom.value.trim())) }, custom, send);

  stayAwake();
  helm.leaveTitle();
  const panel = h("section.panel.panel--run", {},
    h("h1", {}, live.hunt.title), h("p", {}, clock),
    h("div.share", {}, h("img.qr", { src: await QRCode.toDataURL(link, { margin: 1, width: 360 }), alt: "QR code to join" }),
      h("div", {}, h("p", {}, "Players scan this, or open ", h("a", { href: link, target: "_blank" }, link)),
        h("a.contact-button", { href: pageUrl(`screen/${id}`), target: "_blank" }, "Open the big screen"),
        h("small", {}, "Keep this page to yourself: the star behind it is the hidden one."))),
    h("section", {}, h("h2", {}, "The clue"), ...(split ? [h("ul.clue", {}, ...split.map((p) => h("li", {}, p))), h("p", {}, `Each player holds one piece. They open to everyone one by one, from ${clockAt(live.hunt, opens[0])} to ${clockAt(live.hunt, opens.at(-1)!)} on the clock.`)] : [h("p.clue", {}, live.hunt.clue)]), told, coming, own),
    finish, error,
    h("section", {}, h("h2", {}, "Players"), tally, table));
  root.append(panel);
  beside(helm, panel);
  void helm.look(star);

  const shareReport = plainLink("Copy its link", () => void copyLink(shareReport, pageUrl(`report/${id}`)));
  const state = () => JSON.stringify([live.crew, live.hints, live.revealed, live.hunt.refunded, over()]);
  let drawn = "";
  function draw() {
    drawn = state();
    const r = results(live.crew);
    tally.textContent = [plural(r.joined, "player"), `${r.settled} with a home star`, r.meetings > 0 && plural(r.meetings, "meeting"), `${r.found} of ${plural(live.hunt.places, "prize")} won`, r.typical !== null && `${clockText(r.typical)} to find it, typically`].filter(Boolean).join(" · ");
    table.replaceChildren(h("tr", {}, ...["Player", "Home star", "Found it", "Time taken"].map((t) => h("th", {}, t))),
      ...live.crew.map((p) => h("tr", {}, h("td", {}, p.nickname), h("td", {}, p.home ? galaxy.systemAt(p.home.x, p.home.y)!.name : "-"), h("td", {}, p.place ? nth(p.place) : "-"), h("td", {}, p.place ? clockText(p.solvedAt - p.joinedAt) : "-"))));

    const offer = nextHint(stars, star, secret!.said), fit = (...more: Fact[]) => matching(stars, say(star, [...secret!.said, ...more])).length;
    const next = offer && fit(offer) < fit() ? offer : null; // a hint that rules nothing out is no help
    const room = !over() && live.hints.length < MOST_HINTS;
    told.replaceChildren(...live.hints.map((t) => h("p.hint", {}, t.text)));
    told.hidden = !live.hints.length;
    own.hidden = !room;
    if (!coming.querySelector(".busy")) {
      const ready = h("button.contact-button", { onclick: () => next && void give(ready, sentence(say(star, [next]), next), next) }, "Give this hint");
      coming.hidden = !next || !room;
      coming.replaceChildren(...(next ? [h("div.next", {}, h("p", {}, sentence(say(star, [next]), next), h("small", {}, `Leaves ${fit(next)} of the ${fit()} stars that fit now`)), ready)] : []));
    }

    if (!finish.querySelector(".busy")) {
      const left = BigInt(live.hunt.places - live.hunt.finders) * live.hunt.prize;
      const done = live.revealed && live.hunt.refunded;
      const end = h("button.contact-button", {
        onclick: () => busy(end, "Revealing the star", async (tell) => {
          error.textContent = "";
          if (!live.revealed) await chain.reveal(key, id, secret!.star);
          tell("Returning prizes");
          if (!live.hunt.refunded) await chain.refund(key, id);
          await feed.look();
        }, fail).then(draw),
      }, left ? `Reveal the star and take back ${xlm(left)}` : "Reveal the star");
      finish.replaceChildren(...(!over() ? [] : done
        ? [h("section", {}, h("h2", {}, "All done"), h("p", {}, `The star was ${star.name}. Everyone's browser can now check that the hunt was fair.`), h("div.row", {}, h("a.contact-button", { href: pageUrl(`report/${id}`), target: "_blank" }, "Open the report"), shareReport, plainLink("Spreadsheet", () => saveSheet(live))), h("small", {}, "The report is a page you can send to anyone. Its numbers come straight from Stellar."))]
        : [h("section", {}, h("h2", {}, "Time is up"), end)]));
    }
  }

  // Only when something has changed: a button redrawn under a finger misses its tap.
  const changed = () => state() !== drawn && draw();
  const feed = follow(chain, id, 3000, (s) => ((live = s), changed()), (lost) => {
    if (lost) error.textContent = QUIET;
    else if (error.textContent === QUIET) error.textContent = "";
  });
  setInterval(() => {
    clock.textContent = over() ? "The hunt is over" : `${clockText(live.hunt.endsAt - now())} left`;
    changed();
  }, 500);
  draw();
}
