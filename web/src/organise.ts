// The organiser's page: hide a prize, then run the room.
import QRCode from "qrcode";
import { clue, difficulty, FACTS, matching, nextHint, patchFor, say, sentence, suggest } from "yonder-kit/clue";
import type { Fact } from "yonder-kit/clue";
import type { System } from "yonder-kit/galaxy";
import { lockFor } from "yonder-kit/hunt";
import type { Snapshot } from "./chain.ts";
import { plain, Refusal, spot } from "./chain.ts";
import { XLM } from "./config.ts";
import type { World } from "./live.ts";
import { finders, results } from "./crew.ts";
import { follow, pageUrl, patch } from "./live.ts";
import { portrait } from "./portrait.ts";
import { keepSecret, organiser, secretOf } from "./session.ts";
import { busy, clockText, h, now, nth, plural, xlm } from "./ui.ts";

const FACT_NAMES: Record<Fact, string> = { cls: "Kind of star", worlds: "How many worlds", living: "Worlds with life", ringed: "Rings", comet: "Comet", belt: "Asteroid belt", initial: "First letter" };

export async function organise(root: HTMLElement, { chain, galaxy }: World) {
  const key = organiser(), address = key.publicKey();
  let stars: System[] = [], star: System, said = new Set<Fact>();

  const field = (label: string, input: HTMLElement, help = "") => h("label", {}, label, input, help && h("small", {}, help));
  const title = h("input", { type: "text", maxLength: 60, value: "Our star hunt", required: true });
  const prize = h("input", { type: "number", min: "0", max: "1000", step: "1", value: "50", required: true });
  const places = h("input", { type: "number", min: "1", max: "100", value: "3", required: true });
  const minutes = h("input", { type: "number", min: "2", max: "1440", value: "10", required: true });
  const holders = h("input", { type: "number", min: "0", max: "100", value: "0", required: true });
  const hidden = h("div.hidden-star"), words = h("p.clue"), meter = h("p.meter"), facts = h("div.facts"), error = h("p.error", { role: "alert" });
  const create = h("button.primary", {}, "Open the hunt");

  function pick() {
    // A star with a story, whose clue leaves a fair number to search.
    for (let i = 0; i < 60; i++) {
      star = stars[Math.floor(Math.random() * stars.length)];
      if (star.planets.length < 2) continue;
      said = new Set(suggest(stars, star));
      if (difficulty(matching(stars, say(star, said)).length) === "about right") break;
    }
    draw();
  }

  function draw() {
    const n = matching(stars, say(star, said)).length, level = said.size ? difficulty(n) : "too hard";
    hidden.replaceChildren(portrait(star), h("p", {}, h("strong", {}, star.name), ` at ${spot(star)}. Don't show this to your players.`));
    words.textContent = clue(say(star, said)) || "Choose at least one fact.";
    meter.className = `meter ${level.replaceAll(" ", "-")}`;
    meter.textContent = `${plural(n, "star fits", "stars fit")} this clue: ${level}.`;
    facts.replaceChildren(...FACTS.map((f) => h("label.fact", {}, h("input", {
      type: "checkbox", checked: said.has(f),
      onchange: (e: Event) => ((e.target as HTMLInputElement).checked ? said.add(f) : said.delete(f), draw()),
    }), FACT_NAMES[f])));
    create.disabled = !said.size;
  }

  async function newSky() {
    ({ stars } = await patch(galaxy, address, title.value.trim()));
    pick();
  }
  title.addEventListener("change", () => title.value.trim() && void newSky());

  const submit = (e: Event) => {
    e.preventDefault();
    error.textContent = "";
    void busy(create, "Preparing your account", async (tell) => {
      const name = title.value.trim();
      // The sky depends on the title, so make sure the star is in this one.
      const centre = await patchFor(address, name);
      if (Math.abs(star.x - centre.x) > 150 || Math.abs(star.y - centre.y) > 150) await newSky();
      await chain.fund(address);
      tell("Locking the prizes in");
      const endsAt = Math.floor(now()) + Number(minutes.value) * 60;
      const lock = await lockFor({ organiser: address, title: name, endsAt }, star.x, star.y);
      const { id } = await chain.createHunt(key, {
        title: name, clue: clue(say(star, said)), lock, prize: BigInt(prize.value) * XLM, places: Number(places.value), endsAt, minStars: Number(holders.value),
      });
      keepSecret(chain.contract, id, { star: { x: star.x, y: star.y }, said: [...said] });
      location.hash = `#/run/${id}`;
    }, (why) => (error.textContent = plain(why)));
  };

  root.append(h("div.page", {},
    h("a.back", { href: "#/" }, "Yonder"),
    h("h1", {}, "Hide a star"),
    h("form", { onsubmit: submit },
      h("fieldset", {}, h("legend", {}, "1. Name it"), field("Title", title, "Each title gets its own patch of the galaxy.")),
      h("fieldset", {}, h("legend", {}, "2. The hidden star"), hidden, h("div.row", {}, h("button", { type: "button", onclick: pick }, "Choose another star"))),
      h("fieldset", {}, h("legend", {}, "3. The clue"), words, meter, facts, h("small", {}, "Facts you leave out can be hints later.")),
      h("fieldset.grid", {}, h("legend", {}, "4. The prizes"),
        field("Prize for each winner, in test XLM", prize), field("How many winners", places), field("Minutes", minutes),
        field("Certificates needed to join", holders, "0 lets everyone in.")),
      error, create,
      h("p.small", {}, "Test network only: the money has no value. The key that runs this hunt stays in this browser, so keep using this computer.")),
  ));
  await newSky();
}

/** The control room for a hunt this browser opened. */
export async function run(root: HTMLElement, { chain, galaxy }: World, id: number) {
  const first = await chain.snapshot(id);
  if (!first) throw new Refusal(3);
  let live: Snapshot = first;
  const secret = secretOf(chain.contract, id), key = organiser();
  if (!secret || live.hunt.organiser !== key.publicKey()) throw new Refusal(0, "This hunt was opened in another browser. Run it from there.");
  const { stars } = await patch(galaxy, live.hunt.organiser, live.hunt.title);
  const star = galaxy.systemAt(secret.star.x, secret.star.y)!;
  const link = pageUrl(`play/${id}`), over = () => now() >= live.hunt.endsAt;

  const clock = h("strong.clock"), tally = h("p"), table = h("table"), hints = h("div"), finish = h("div"), error = h("p.error", { role: "alert" });
  const fail = (e: unknown) => (error.textContent = plain(e));
  const custom = h("input", { type: "text", maxLength: 140, placeholder: "Or write your own hint", ariaLabel: "Your own hint" });
  const give = (button: HTMLButtonElement, text: string, fact?: Fact) => busy(button, "Sending", async () => {
    error.textContent = "";
    await chain.hint(key, id, text);
    if (fact) secret.said.push(fact), keepSecret(chain.contract, id, secret);
    custom.value = "";
    await feed.look();
  }, fail).then(draw);

  root.append(h("div.page", {},
    h("a.back", { href: "#/" }, "Yonder"),
    h("h1", {}, live.hunt.title), h("p", {}, clock),
    h("div.share", {}, h("img.qr", { src: await QRCode.toDataURL(link, { margin: 1, width: 360 }), alt: "QR code to join" }),
      h("div", {}, h("p", {}, "Players scan this, or open ", h("a", { href: link }, link)),
        h("a.button.primary", { href: pageUrl(`screen/${id}`), target: "_blank" }, "Open the big screen"))),
    h("section", {}, h("h2", {}, "The clue"), h("p.clue", {}, live.hunt.clue), hints),
    finish, error,
    h("section", {}, h("h2", {}, "Players"), tally, table),
  ));

  function draw() {
    const r = results(live.crew);
    tally.textContent = [plural(r.joined, "player"), `${r.settled} with a home star`, `${r.found} of ${live.hunt.places} prizes won`, r.typical !== null && `${clockText(r.typical)} to find it, typically`].filter(Boolean).join(" · ");
    table.replaceChildren(h("tr", {}, ...["Player", "Home star", "Found it", "Time taken"].map((t) => h("th", {}, t))),
      ...live.crew.map((p) => h("tr", {}, h("td", {}, p.nickname), h("td", {}, p.home ? galaxy.systemAt(p.home.x, p.home.y)!.name : "-"), h("td", {}, p.place ? nth(p.place) : "-"), h("td", {}, p.place ? clockText(p.solvedAt - p.joinedAt) : "-"))));

    const next = nextHint(stars, star, secret!.said), said = live.hints.map((t) => h("p.hint", {}, t.text));
    if (!hints.querySelector(".busy") && document.activeElement !== custom) {
      const before = matching(stars, say(star, secret!.said)).length;
      const ready = next && h("button", { onclick: () => give(ready!, sentence(say(star, [next]), next), next) }, `Hint: “${sentence(say(star, [next]), next)}” (${before} stars → ${matching(stars, say(star, [...secret!.said, next])).length})`);
      const send = h("button", {}, "Send");
      hints.replaceChildren(...said, ...(over() ? [] : [h("div.row", {}, ready), h("form.row", { onsubmit: (e: Event) => (e.preventDefault(), custom.value.trim() && give(send, custom.value.trim())) }, custom, send)]));
    }

    if (!finish.querySelector(".busy")) {
      const left = BigInt(live.hunt.places - live.hunt.finders) * live.hunt.prize;
      const done = live.revealed && live.hunt.refunded;
      const end = h("button.primary", {
        onclick: () => busy(end, "Revealing the star", async (tell) => {
          error.textContent = "";
          if (!live.revealed) await chain.reveal(key, id, secret!.star);
          tell("Returning prizes");
          if (!live.hunt.refunded) await chain.refund(key, id);
          await feed.look();
        }, fail).then(draw),
      }, left ? `Reveal the star and take back ${xlm(left)}` : "Reveal the star");
      finish.replaceChildren(...(!over() ? [] : done
        ? [h("section", {}, h("h2", {}, "All done"), h("p", {}, `The star was ${star.name}. Everyone's browser can now check that the hunt was fair.`), h("button", { onclick: () => save(live) }, "Download the results"))]
        : [h("section", {}, h("h2", {}, "Time is up"), end)]));
    }
  }

  const feed = follow(chain, id, 3000, (s) => ((live = s), draw()), (lost) => lost && (error.textContent = "Stellar is not answering. Still trying."));
  let was = over();
  const tick = setInterval(() => {
    clock.textContent = over() ? "The hunt is over" : `${clockText(live.hunt.endsAt - now())} left`;
    if (over() !== was) (was = over()), draw();
  }, 500);
  draw();
  return () => (feed.stop(), clearInterval(tick));
}

/** The results as a spreadsheet. */
function save({ hunt, crew }: Snapshot) {
  const rows = [["nickname", "address", "joined", "home star", "place", "seconds to find"],
    ...[...finders(crew), ...crew.filter((p) => !p.place)].map((p) => [p.nickname, p.address, new Date(p.joinedAt * 1000).toISOString(), p.home ? spot(p.home) : "", p.place || "", p.place ? p.solvedAt - p.joinedAt : ""])];
  const csv = rows.map((r) => r.map((v) => `"${v}"`).join(",")).join("\n");
  h("a", { href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: `yonder-hunt-${hunt.id}.csv` }).click();
}
