// Meeting someone in a hunt: one of you shows a code, the other scans it, and a
// line joins your two stars. Both of you sign, and only the one who scans sends.
import QRCode from "qrcode";
import { CODE, CODE_LIFE, inviter } from "yonder-kit/meet";
import { meetSound, tick as click } from "./audio.ts";
import type { Chain, Hunter, Place, Receipt, Snapshot } from "./chain.ts";
import { plain, spot } from "./chain.ts";
import { strangers } from "./crew.ts";
import { buzz } from "./device.ts";
import { LEDGER_MS } from "./config.ts";
import { pageUrl } from "./live.ts";
import type { Scanner } from "./scan.ts";
import type { Hand } from "./pieces.ts";
import { button, link, progress, written } from "./sheet.ts";
import type { Signer } from "./signer.ts";
import { busy, clockText, h, plural } from "./ui.ts";
import { WALLET } from "./wallet.ts";

/** Seconds before a code that nobody scanned gives way to a new one. It lasts two
 *  minutes, so whoever scans it always has at least one left to say yes. */
const FRESH = 60;
/** A wallet's owner has to agree to each code, so theirs lasts for five minutes,
 *  and is taken off show after four. In ledgers, and in seconds. */
const LONG_LIFE = 60, LONG_FRESH = 240;

/** A code's address, as the QR shows it: the hunt, then the code. */
export const MEET = /#\/meet\/(\d{1,9})\/([\w-]{144})$/;

type Me = Hunter & { home: Place };
interface Table {
  chain: Chain;
  key: Signer;
  hunt: number;
  centre: Place;
  live: () => Snapshot;
  me: () => Me;
  /** A star's name. */
  called: (star: Place) => string;
  /** Notes a meeting this browser sent, and reads the hunt again. */
  done: (met: Place, receipt: Receipt) => Promise<void>;
  /** The hunt's clue, if it is a shared one. */
  clue: {
    held: () => Hand | null;
    /** Someone with a piece they need. */
    seek: () => Hunter | undefined;
    /** The piece a friend brought them, and whether it was new. */
    brings: (friend: Hunter) => { text: string; fresh: boolean } | null;
    /** Whether they are still looking for the hidden star. */
    wanted: () => boolean;
  };
  /** Shows these stars on the map. */
  look: (stars: Place[]) => void;
  redraw: () => void;
  leave: () => void;
}

export interface Meeting {
  /** What the sheet says now. */
  draw: () => HTMLElement[];
  /** Whoever they are deciding whether to meet. */
  facing: () => Hunter | undefined;
  /** Puts the camera away and lets the code go. */
  close: () => void;
}

/** Opens on your own code, or on someone else's if you have just scanned it. */
export function meeting(table: Table, scanned?: string): Meeting {
  const { chain, key, hunt, centre, live, me, called, clue, redraw, leave } = table, address = key.publicKey();
  let view: "show" | "scan" | "greet" | "joined" = scanned ? "greet" : "show", code = scanned ?? "", error = "";
  let camera: Scanner | null = null, opening = false, closed = false;
  let known = me().met.length, friend: Hunter | null = null, receipt: Receipt | null = null;
  const qr = h("img.qr", { alt: "Your code, for someone you meet to scan" });
  let madeAt = -Infinity, madeFor = 0, making = false;
  const lasts = key.asks ? LONG_FRESH : FRESH, left = () => madeAt / 1000 + lasts - performance.now() / 1000;
  /** Whether there is a code to show. A wallet's code goes when its time is up, or once it is used. */
  const ready = () => !!qr.getAttribute("src") && left() > 0 && madeFor === me().met.length;
  const countdown = h("span");

  const person = (star: Place) => live().crew.find((p) => p.home && spot(p.home) === spot(star));

  async function sign() {
    const asked = performance.now(), mine = await chain.invite(key, hunt, key.asks ? LONG_LIFE : CODE_LIFE);
    qr.src = await QRCode.toDataURL(pageUrl(`meet/${hunt}/${mine}`), { margin: 2, width: 720, errorCorrectionLevel: "L" });
    madeAt = asked; // its time began to run while a wallet was being read
    madeFor = me().met.length;
  }
  /** Signs a new code, unless the one on show is still good. A meeting since it was made may have spent it. */
  async function refresh() {
    const friends = me().met.length;
    if (view !== "show" || making || document.hidden || (friends === madeFor && left() > 0)) return;
    making = true;
    if (friends !== madeFor) (madeFor = friends), qr.removeAttribute("src");
    try {
      await sign();
      if (error) (error = ""), redraw();
    } catch (e) {
      const why = plain(e);
      madeAt = performance.now() - (FRESH - 5) * 1000; // and again in five seconds
      if (why !== error) (error = why), qr.removeAttribute("src"), redraw();
    }
    making = false;
  }
  /** A wallet is asked only when its owner taps the button. */
  function tend() {
    if (!key.asks) return void refresh();
    countdown.textContent = clockText(left());
    if (qr.getAttribute("src") && !ready()) qr.removeAttribute("src"), view === "show" && redraw();
  }
  const timer = setInterval(tend, 1000);

  function go(to: typeof view) {
    error = "";
    if (to !== "scan") camera?.stop(), (camera = null);
    view = to;
    if (to === "show") known = me().met.length, tend();
    redraw();
  }

  async function openCamera() {
    if (opening) return;
    opening = true;
    go("scan");
    try {
      const { scan } = await import("./scan.ts"), opened = await scan(read);
      if (closed || view !== "scan") opened.stop();
      else (camera = opened), redraw();
    } catch (e) {
      console.warn("no camera", e);
      error = "This browser can't use the camera here. Open your phone's own camera app and point it at their code instead.";
      if (view === "scan") redraw();
    }
    opening = false;
  }
  function read(text: string) {
    if (view !== "scan") return;
    const seen = text.match(MEET), wrong = !seen ? "That is not a code for meeting someone. Ask them to tap Meet someone." : Number(seen[1]) !== hunt ? "That code is from another hunt." : "";
    if (wrong && wrong !== error) (error = wrong), redraw();
    if (!seen || wrong) return;
    buzz(30);
    code = seen[2];
    go("greet");
  }

  function met(who: Hunter | null) {
    friend = who;
    known = me().met.length;
    if (who?.home) table.look([me().home, who.home]);
    meetSound();
    buzz(60, 50, 120);
    go("joined");
  }

  function show() {
    const helper = clue.wanted() && clue.seek(), near = helper || strangers(live().crew, me(), centre)[0], friends = me().met.map((s) => person(s)?.nickname).filter(Boolean);
    const seal = button("Sign my code", { onclick: () => void busy(seal, `Asking ${WALLET}`, async () => ((error = ""), await sign()), (e) => (error = plain(e))).finally(() => closed || (tend(), redraw())) });
    return [
      h("h2", {}, "Meet someone"),
      ...(key.asks && !ready() ? [h("p", {}, "Your wallet signs a code, someone scans it, and a line joins your two stars for good."), h("div.row", {}, seal), h("p.small", {}, "All the code can do is join your star to one other person's. It lasts for four minutes.")]
        : [h("p", {}, "Ask them to scan this. A line will join your two stars for good."), h("div.code", {}, qr), h("p.small", {}, ...(key.asks ? ["It works for one person, for ", countdown, "."] : ["It works for one person, and changes every minute."]))]),
      helper ? h("p.quest", {}, h("strong", {}, helper.nickname), " holds a piece of the clue you need. Can you find them?")
        : near && h("p.quest", {}, "The star nearest yours is ", h("strong", {}, near.nickname), "'s. Can you find them?"),
      friends.length > 0 && h("p.small", {}, `You have met ${friends.join(", ")}.`),
      h("div.row", {}, button("Scan theirs", { onclick: () => (click(), void openCamera()) }), link("Back", leave)),
    ];
  }
  const look = () => [
    h("h2", {}, "Scan their code"),
    h("p", {}, "Point your camera at the code on their screen."),
    h("div.code", {}, camera ? camera.view : h("span", {}, error ? "" : "Starting the camera")),
    h("div.row", {}, link("Show mine instead", () => go("show")), link("Back", leave)),
  ];

  const from = () => (CODE.test(code) ? inviter(code) : ""), facing = () => (view === "greet" ? live().crew.find((p) => p.address === from() && p.address !== address) : undefined);
  function greet() {
    const other = facing();
    const back = h("div.row", {}, button("Show my code", { onclick: () => (click(), go("show")) }), link("Back", leave));
    if (from() === address) return [h("h2", {}, "That is your own code"), h("p", {}, "Let someone else scan it."), back];
    if (!other?.home) return [h("h2", {}, "Nobody here has that code"), h("p", {}, "It may be from someone who has not claimed a star in this hunt yet."), back];
    const { home, nickname } = other;
    if (me().met.some((s) => spot(s) === spot(home))) return [h("h2", {}, `You and ${nickname} have met`), h("p", {}, "Your stars are already joined. Find someone new."), back];
    table.look([me().home, home]);
    const yes = button("Join our stars", {
      onclick: () => void busy(yes, "Joining your stars", async () => {
        error = "";
        receipt = await chain.meet(key, hunt, code);
        await table.done(home, receipt);
        met(other);
      }, (e) => (error = plain(e))).finally(() => closed || view !== "greet" || redraw()),
    });
    return [h("p.moment", {}, "You found"), h("h2", {}, nickname), h("p", {}, `Their star is ${called(home)}. Yours is ${called(me().home)}.`), clue.held() && h("p", {}, "Join your stars and you each see the other's piece of the clue."), h("div.row", {}, yes, error && link("Scan again", () => void openCamera()), link("Not now", leave))];
  }

  /** What a friend's piece says, in a hunt with a shared clue. */
  function swapped() {
    const held = clue.wanted() && clue.held(), piece = held && friend && clue.brings(friend);
    if (!held || !piece) return [];
    return [h("p.piece", {}, h("small", {}, piece.fresh ? `${friend!.nickname}'s piece of the clue` : "A piece you had already"), piece.text), progress(held)];
  }
  function joined() {
    const hunting = clue.wanted(), held = hunting && clue.held(), again = () => ((receipt = null), go("show"));
    const ready = hunting && (!held || held.have === held.pieces.length);
    return [
    h("p.moment", {}, "Two stars, joined"),
    h("h2", {}, friend ? `You met ${friend.nickname}.` : "You met someone new."),
    ...swapped(),
    receipt ? written(chain, receipt) : h("p.receipt", {}, "Written to Stellar, signed by you both."),
    !held && me().met.length > 1 && h("p", {}, `That makes ${plural(me().met.length, "person", "people")} you have met here.`),
    h("div.row", {}, ...(ready ? [button("Find the hidden star", { onclick: () => (click(), leave()) }), link("Meet someone else", again)] : [button("Meet someone else", { onclick: () => (click(), again()) }), link(held ? "Back to the clue" : "Back", leave)])),
    ];
  }

  tend();
  return {
    facing,
    draw() {
      const now = me().met;
      if (view === "show" && now.length > known) {
        receipt = null;
        queueMicrotask(() => closed || met(person(now.at(-1)!) ?? null));
      }
      const parts = { show, scan: look, greet, joined }[view]();
      return [...parts, error && h("p.err", { role: "alert" }, error)].filter((p) => p instanceof HTMLElement);
    },
    close() {
      closed = true;
      clearInterval(timer);
      camera?.stop();
    },
  };
}
