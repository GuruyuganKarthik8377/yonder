// The journey: the title, the flight to a first star, and exploring from there.
// Hunts have pages of their own (play.ts, organise.ts, screen.ts) on the same stage,
// and so does the Daily Star (daily.ts).
import { patchFor, REACH } from "yonder-kit/clue";
import { DAILY, dayAt, titleOf } from "yonder-kit/daily";
import { points } from "yonder-kit/galaxy";
import { initAudio, isMuted, setMuted, tick, warpSound } from "./audio.ts";
import { dressed, pngOf } from "./certificate.ts";
import { plain as friendly, Refusal, spot } from "./chain.ts";
import type { Chain, Discovery, News, Pilot, Place } from "./chain.ts";
import { clock, now } from "./clock.ts";
import { CONTRACT, COORD_MAX, LEDGER_MS, NETWORK } from "./config.ts";
import { cellOf, tidyName, type Cosmos, type Planet, type StarPoint, type System } from "./cosmos.ts";
import { cabinet } from "./badges.ts";
import { almanac, apart, chance, type Coming } from "./alignment.ts";
import { finished } from "./daybook.ts";
import { dedication } from "./dedicate.ts";
import { askToTilt, buzz, tilt, tiltNeedsAsking } from "./device.ts";
import { tank } from "./fuel.ts";
import { Helm } from "./helm.ts";
import { openChain, openGalaxy, KEEP, MEET } from "./live.ts";
import { pulse } from "./pulse.ts";
import { floating } from "./floating.ts";
import { ignite } from "./moments.ts";
import { captainsLog, claimLine, courseLine, HALL_LINE, INTRO, NAMED, OPENING, plain as spoken, type Line, planetLines, planetQuestion, QUESTIONS, SUPPLY_LINE, warpLine } from "./narration.ts";
import { asTold, differences, rows, type Row } from "./proof.ts";
import type { Stage } from "./scene.ts";
import { account, adopt, carried, daybook, guest, handedOver, hasGuest, kept, letGo, myAddress, useWallet, wallet } from "./session.ts";
import { copyLink } from "./sheet.ts";
import { $, card, esc, reducedMotion, sleep, wash } from "./show.ts";
import { store } from "./store.ts";
import { keepCurrent } from "./update.ts";
import { clockText, PATIENCE, raiseCursor, short, wait, whenSlow } from "./ui.ts";
import { canHaveWallet, current, installed, leave, rightNetwork, WALLET } from "./wallet.ts";
import { atControls, hush, readOut, shipThen, speak } from "./voice.ts";
import { why } from "./why.ts";

const fmt = (n: number) => n.toLocaleString("en-US");
const count = (n: number, one: string) => `${fmt(n)} ${one}${n === 1 ? "" : "s"}`;
const pad = (n: number) => String(n).padStart(2, "0");

// ================= scenes =================
const SCENES = ["Beginning", "Mission", "Galaxy", "Jump", "Arrival", "Flyby", "Explorers"] as const;
const LAST = SCENES.length - 1;
let scene = 0;
let reached = 0;
let busy = false;
let autoTimer = 0;

let cosmos: Cosmos;
let stage: Stage;
let speed = 1;
let simH = 0;
let lastT = performance.now();
let sys: System | null = null;
let disco: Discovery | null | undefined; // who the chain says discovered sys; undefined until it has been read
/** The connection to Stellar, made once and only when something needs it: the title doesn't wait for it. */
let link_: Promise<Chain> | null = null;
const chain = () => (link_ ??= openChain(cosmos).then((c) => c.chain).catch((e) => ((link_ = null), Promise.reject(e))));
const about = (address: string) => `${NETWORK.explorer}/${address.startsWith("C") ? "contract" : "account"}/${address}`;
const out = (href: string, label: string, cls = "log__link") => `<a class="${cls}" href="${href}" target="_blank" rel="noopener">${label} ↗</a>`;
let focus = -1;
let exploring = false;
let piloting = false;

// ================= the log =================
type Layout = "center" | "left";
interface LogSpec {
  layout: Layout;
  bright?: boolean;
  question?: string; // the headline the lines answer
  lines: Line[];
  data?: string;
  actions?: string;
}
const log = $("log");
let logToken = 0;

/** Log exit: fade out of focus. */
async function hideLog(): Promise<void> {
  logToken++;
  hush();
  if (!log.hasAttribute("data-shown")) return;
  log.removeAttribute("data-shown");
  await sleep(reducedMotion ? 150 : 600);
}

// ================= scene transitions =================
const reveal = (ms = 1100) => (Number(getComputedStyle($("fade")).opacity) > 0 ? wash("", 0, ms) : Promise.resolve());

/** Freeze the last frame, switch scenes underneath, then open the new one through a window:
 *  "side" sweeps in from the right.
 *  Driven per frame with smootherstep stages, so the edges never jump in speed. */
const smooth = (t: number) => t * t * t * (t * (6 * t - 15) + 10);
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));
const WIPES = {
  // a strip right of centre snaps to the right edge, holds at half, then sweeps left over everything
  side: {
    ms: 2500,
    rect(t: number) {
      const a = smooth(clamp01(t / 0.24)), b = smooth(clamp01((t - 0.42) / 0.58));
      return [0, 30 * (1 - a), 9 * (1 - a), (46 + 4 * a) * (1 - b)];
    },
  },
};
async function wipe(kind: keyof typeof WIPES, swap: () => void, here: () => boolean) {
  if (reducedMotion) return swap();
  const canvas = $("stage"), snap = $<HTMLCanvasElement>("snap"), { ms, rect } = WIPES[kind];
  stage.snapshotTo(snap);
  snap.hidden = false;
  const clip = (t: number) => (canvas.style.clipPath = `inset(${rect(t).map((v) => `${v.toFixed(3)}%`).join(" ")})`);
  clip(0);
  swap();
  const t0 = performance.now();
  await new Promise<void>((done) => {
    const frame = (now: number) => {
      const t = clamp01((now - t0) / ms);
      clip(t);
      if (t < 1 && here()) requestAnimationFrame(frame);
      else done();
    };
    requestAnimationFrame(frame);
  });
  canvas.style.clipPath = "";
  snap.hidden = true;
}

/** Show the log for the current scene and type (or speak) its lines. Resolves when done or replaced. */
async function showLog(spec: LogSpec): Promise<boolean> {
  const hidden = hideLog(), token = logToken;
  await hidden;
  if (token !== logToken) return false; // something newer has the log
  log.className = `log log--${spec.layout}${spec.bright ? " log--bright" : ""}`;
  $("logQ").textContent = "";
  $("logBody").innerHTML = spec.lines.map(() => `<p class="log__text"><span class="t"></span><span class="u"></span></p>`).join("");
  $("logData").innerHTML = spec.data ?? "";
  $("logActions").innerHTML = spec.actions ?? "";
  $("logActions").hidden = !spec.actions;
  const ps = [...$("logBody").children] as HTMLElement[];
  spec.lines.forEach((l, i) => (ps[i].querySelector(".u")!.innerHTML = marked(l.text, 0, Infinity)));
  log.setAttribute("data-typing", "");
  $("logStory").scrollTop = 0;
  fit();
  void log.offsetWidth;
  log.setAttribute("data-shown", "");
  syncPanel();
  if (spec.question) titleIn($("logQ"), spec.question);
  await sleep(reducedMotion ? 0 : 250);
  for (let i = 0; i < spec.lines.length; i++) {
    if (token !== logToken) return false;
    const p = ps[i];
    const line = spec.lines[i].text;
    follow(p);
    await speak({ text: spoken(line), clips: spec.lines[i].clips }, (_text, upto) => {
      if (token !== logToken) return;
      p.querySelector(".t")!.innerHTML = marked(line, 0, upto);
      p.querySelector(".u")!.innerHTML = marked(line, upto, Infinity);
    });
    if (token !== logToken) return false;
  }
  log.removeAttribute("data-typing");
  follow($("logData"));
  return true;
}

/** Whether the window is too short for the whole log. Then its story scrolls. */
const fit = () => log.toggleAttribute("data-long", $("logStory").scrollHeight > $("logStory").clientHeight + 1);
/** Where the story scrolls, bring this part of it into view: from its top, if it doesn't all fit. */
function follow(part: HTMLElement) {
  const story = $("logStory"), room = story.clientHeight;
  if (!log.hasAttribute("data-long")) return;
  const top = part.getBoundingClientRect().top - story.getBoundingClientRect().top + story.scrollTop;
  story.scrollTo({ top: Math.min(top, top + part.offsetHeight + 20 - room), behavior: reducedMotion ? "auto" : "smooth" });
}

/** HTML for plain-text characters [from, to) of a line, with its *marked* phrase as <em>. */
function marked(line: string, from: number, to: number): string {
  let out = "", i = 0, em = false, open = false;
  for (const ch of line) {
    if (ch === "*") { em = !em; continue; }
    if (i >= from && i < to) {
      if (em !== open) (out += em ? "<em>" : "</em>"), (open = em);
      out += esc(ch);
    }
    i++;
  }
  return open ? out + "</em>" : out;
}

/** A headline arrives word by word, rising into focus. */
function titleIn(el: HTMLElement, text: string) {
  el.innerHTML = text.split(" ").map((w, i) => `<i class="word" style="--i:${i}">${esc(w)}</i>`).join(" ");
}

/** Re-render only the data / actions part (claim state, time-lapse) without retyping. */
function refreshLogParts(data?: string, actions?: string) {
  if (data !== undefined) $("logData").innerHTML = data;
  if (actions !== undefined) {
    $("logActions").innerHTML = actions;
    $("logActions").hidden = !actions;
  }
  fit();
  if (!log.hasAttribute("data-typing")) follow($("logData"));
}
/** Whether the wheel or a finger here moves some of the log's text, and so not the journey. */
function scrolls(at: EventTarget | null): boolean {
  for (let el = at as HTMLElement | null; el && el !== log; el = el.parentElement)
    if (el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflowY === "auto") return true;
  return false;
}

/** Shift the 3D view so the system sits beside the log, not under it. */
function syncPanel() {
  if (!stage) return;
  const left = log.classList.contains("log--left") && log.hasAttribute("data-shown");
  const d = $("dossier"), right = d.classList.contains("dossier--on") ? innerWidth - d.getBoundingClientRect().left : 0;
  if (scene === 4 && innerWidth > 760) return stage.setPanel(0); // Arrival: the system sits in the middle of the screen
  stage.setPanel((left ? log.getBoundingClientRect().right : 0) - right); // centre the system in the gap between
}

// ================= journey arc =================
function buildJourney() {
  const ol = $("steps");
  // points on the arc "M0 20 A610 610 0 0 1 260 20"
  const R = 610, cx = 130, cy = 20 + Math.sqrt(R * R - 130 * 130);
  SCENES.forEach((name, i) => {
    const x = 12 + (i / LAST) * 236;
    const y = cy - Math.sqrt(R * R - (x - cx) ** 2);
    const li = document.createElement("li");
    li.innerHTML = `<button class="journey__step" style="--x:${(x / 260) * 100}%;--y:${y}px" data-step="${i}"><span class="u-visually-hidden">${pad(i)} ${name}</span></button>`;
    ol.appendChild(li);
  });
}
/** Arrival: the lander waits bottom centre and the first flight key takes it. */
const FLY_START = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "KeyR", "KeyF", "KeyQ", "KeyE"]);
function syncShip() {
  if (!stage) return;
  const front = scene === 4 && !exploring;
  stage.setShipFront(front);
  document.body.classList.toggle("ship-ready", front && !piloting);
}
/** They asked for the lander while the view was still settling: they get it as soon as it has. */
let wantsShip = false;
function flyFromArrival(code?: string) {
  if (busy) return void (wantsShip = true);
  setPilot(true);
  if (piloting && code) stage.ships?.press(code);
}

function updateJourney() {
  syncShip();
  document.body.dataset.scene = String(scene);
  document.body.classList.toggle("film", scene > 0 && scene !== 3); // the bars open for the jump
  document.querySelectorAll<HTMLButtonElement>(".journey__step").forEach((b, i) => {
    b.toggleAttribute("aria-current", i === scene);
    b.toggleAttribute("data-passed", i < scene);
    b.setAttribute("aria-disabled", String(i > reached));
  });
  $("journeyLabel").textContent = `${pad(scene)} · ${SCENES[scene]}`;
  $("journey").classList.toggle("journey--on", scene > 0);
  const cue = $("cue");
  cue.hidden = scene === 0;
  $("skipBtn").hidden = scene >= 3; // skipping mid-jump would leave the tunnel running
  $("timeCtl").hidden = scene !== 4 && scene !== 5;
  cue.toggleAttribute("data-start", scene <= 1);
  cue.toggleAttribute("data-end", scene === LAST);
  cue.toggleAttribute("data-busy", busy);
}

// ================= navigation =================
let sceneVisit = 0; // bumps on every scene change, so a scene's delayed steps can tell they've been left
const CUT = SCENES.length; // where a change comes from when the one before it was cut short: the stage may show anything
/** The stage shows the star the journey is at, so the camera can simply fly on. */
const atStar = () => stage.mode === "system" && stage.sys === sys;
async function goTo(n: number, opts: { force?: boolean } = {}) {
  n = Math.max(0, Math.min(LAST, n));
  if ((busy && !opts.force) || (n === scene && !opts.force)) return;
  if (n > reached + 1 && !opts.force) return;
  if (n === 5 && sys && !sys.planets.length) n = scene === 6 ? 4 : 6; // no planets to visit: step over the chapter
  clearTimeout(autoTimer);
  card("", "");
  if (exploring) setExplore(false, false);
  if (piloting) setPilot(false, false);
  if (n !== 4) hideDossier();
  const from = busy && !atStar() ? CUT : scene;
  busy = true;
  scene = n;
  const visit = ++sceneVisit;
  wantsShip = false;
  reached = Math.max(reached, n);
  updateJourney();
  tick();
  try {
    await enter(n, from, () => visit === sceneVisit);
  } finally {
    if (visit === sceneVisit) {
      busy = false;
      updateJourney();
      if (wantsShip) setPilot(true);
      wantsShip = false;
    }
  }
}
const next = () => goTo(scene + 1);
const prev = () => (scene > 1 ? goTo(scene === 4 ? 2 : scene - 1) : undefined); // back from Arrival skips the jump

/** during the intro, move on by itself once the narrator finishes */
function autoNext(after: number) {
  clearTimeout(autoTimer);
  const at = scene;
  autoTimer = window.setTimeout(() => scene === at && !busy && next(), after);
}

let target: System;

let titleRead = false; // read, or being read
async function readTitle() {
  if (titleRead || scene !== 0 || modal.open) return;
  titleRead = true;
  $("soundNote").hidden = true;
  titleRead = await readOut(OPENING);
  if (titleRead) document.body.classList.remove("unheard");
  else $("soundNote").hidden = isMuted() || !unheard(); // held back until the first click: say so
}
/** Into the journey. If the browser kept the title silent until this click, it is read first; a second click skips it. */
async function begin() {
  if (!titleRead && !isMuted()) {
    $("beginBtn").textContent = "Skip";
    await readTitle();
  }
  if (scene === 0) void goTo(1);
}

/** Black over the whole screen, with the log gone, so that the stage can change unseen. */
const blackout = (ms: number) => Promise.all([hideLog(), Number(getComputedStyle($("fade")).opacity) < 1 ? wash("#000", 1, ms) : 0]);

/** Plays the way into a chapter. `here` says whether it is still the one wanted: after every wait it may not be,
 *  and then the stage, the log and the fade belong to the newer one. */
async function enter(n: number, from: number, here: () => boolean) {
  if (n === 0) return void home();
  if (from === 0) hush(); // the title may still be being read
  $("opening").classList.add("opening--gone");
  // going back (not the planet <-> system camera moves): fade through black
  if (n < from && !(n === 4 && from === 5)) {
    await blackout(from === CUT ? 350 : 700);
    if (!here()) return;
  }
  if (n === 1) {
    stage.showHorizon(target.star.color);
    void reveal();
    await stage.sunrise(2.6);
    if (!here()) return;
    showLog({ layout: "center", question: QUESTIONS.mission, lines: INTRO.slice(0, 2), data: missionData() }).then((ok) => ok && autoNext(3400));
    return;
  }
  if (n === 2) {
    // the log fades as the camera starts to push into the moon; its dark face fills the screen,
    // then the galaxy rises out of the black (the text arrives on the dark, as in the reference)
    const stars = cosmos.areaStars(target.x - 90, target.y - 90, 180, 180);
    if (from === 1) await Promise.all([hideLog(), stage.dive(2.4)]);
    if (!here()) return;
    await blackout(from === 1 ? 180 : 700);
    if (!here()) return;
    stage.showGalaxy(stars, target.x, target.y, 0.9);
    void stage.galaxyFlight(20);
    void reveal(1900);
    await sleep(500);
    if (!here()) return;
    showLog({ layout: "left", question: QUESTIONS.galaxy, lines: [INTRO[2], courseLine(target)], data: galaxyData(target, stars) }).then((ok) => ok && autoNext(3400));
    return;
  }
  if (n === 3) {
    // the jump starts straight from the Galaxy view (no wipe): the log fades as the stars begin to stream
    const JUMP = 4.4, jumpAt = performance.now();
    const fading = hideLog();
    stage.setPanel(0); // ease the tunnel to the screen centre
    if (from !== 2) stage.showGalaxy(cosmos.areaStars(target.x - 90, target.y - 90, 180, 180), target.x, target.y, 0.9); // the same sky as Galaxy
    warpSound(JUMP);
    const jump = stage.warpJump(JUMP, from === 2);
    await fading;
    if (!here()) return;
    void reveal(300);
    void showLog({ layout: "center", question: QUESTIONS.jump, lines: [warpLine(target)], data: jumpData(sys !== target ? sys : null, target) });
    // the flash builds with the last of the acceleration and peaks as the jump ends
    await Promise.all([jump, sleep(reducedMotion ? 0 : (JUMP - 0.52) * 1000 - (performance.now() - jumpAt)).then(async () => { if (here()) await Promise.all([wash("#fff", 1, 520), hideLog()]); })]);
    if (here()) void goTo(4, { force: true });
    return;
  }
  if (n === 4) return arrive(target, from, here);
  if (n === 5) {
    if (!sys) return;
    if (!atStar()) {
      await blackout(500);
      if (!here()) return;
      if (stage.sys === sys) stage.resume();
      else stage.showSystem(sys);
      if (disco === undefined) void refreshDiscovery();
    }
    void reveal(900);
    if (focus < 0) focus = Math.max(0, sys.planets.findIndex((p) => p.habitable));
    return flyby(focus);
  }
  if (n === 6) return explorers(from, here);
}

// ================= Act 3/4: arrival =================
async function arrive(s: System, from: number, here: () => boolean) {
  const fading = hideLog(); // fades alongside whatever the camera does next
  if (sys !== s || from === 3) {
    sys = s;
    disco = undefined;
    claimState = {};
    history.replaceState(null, "", `#${s.x},${s.y}`);
    $("coordTxt").textContent = `· ${s.x}, ${s.y}`;
  }
  focus = -1;
  const jumped = from === 3; // a jump always lands from its white flash, even back at the same star
  if (jumped || !atStar()) {
    if (!jumped) await blackout(500); // skipped here: rise out of black, not the warp flash
    if (!here()) return;
    const known = !jumped && stage.sys === s;
    if (known) stage.resume();
    else stage.showSystem(s);
    if (disco === undefined) void refreshDiscovery();
    void reveal(jumped ? 1600 : known ? 900 : 1300);
    if (known && from === LAST) await stage.overview();
    else {
      card(s.name, `${s.star.spectral} ${s.star.kind}`);
      // the log starts while the camera is still settling in, as in the reference
      await Promise.race([stage.arrive(), sleep(reducedMotion ? 0 : 3300)]);
    }
  } else {
    void reveal(900);
    if (from >= 5) await stage.overview();
  }
  await fading;
  if (!here()) return;
  const hurry = clock.ledger > 0 && !!chance(cosmos, s, clock.now(), 300_000 / LEDGER_MS); // its planets are about to line up: no time for the whole story
  void showLog({ layout: "left", question: QUESTIONS.arrival, lines: hurry ? captainsLog(s).slice(0, 1) : [...(tank.endless ? [] : [SUPPLY_LINE]), ...captainsLog(s)], data: systemData(), actions: systemActions() }); // narration never blocks paging
  showDossier(s);
}

// The log holds narration and one main action, as in the reference; extras are small text links.
const link = (act: string, label: string) => `<button class="log__link" data-act="${act}">${label}</button>`;

/** The flag: a paragraph after the narration, re-rendered in place as the chain answers. */
function systemData(): string {
  return `<p class="log__text log__flag">${flagLine()}</p><p class="log__text aligned" id="aligned">${alignedLine()}</p>`;
}

/** Whether a claim would be in time for an alignment, counted down to the second. */
function alignedLine(): string {
  if (!sys || !clock.ledger || claimState.pending) return "";
  const now = cosmos.alignment(sys, Math.floor(simH)); // as the scene draws it
  if (disco) {
    const n = cosmos.alignment(sys, disco.ledger);
    return [n && `Claimed as ${n} planets stood in line. Its certificate says so.`, now && `The gold line joins ${now} planets that are in line now.`].filter(Boolean).join(" ");
  }
  const c = chance(cosmos, sys, clock.now(), 2 * 3_600_000 / LEDGER_MS);
  const late = now ? `The gold line joins ${now} planets in line${speed === 1 ? ", but a claim would land too late" : ""}. ` : "";
  if (!c) return late;
  if (c.open) return `<b>${c.planets} planets are in line</b>${now ? ", along the gold line" : ""}. Claim it in the next ${Math.ceil(c.seconds)} s and its certificate says so for good.`;
  if (late) return `${late}Planets line up here again in <b>${clockText(c.seconds)}</b>.`;
  return `${c.planets} planets line up in <b>${clockText(c.seconds)}</b>. Claim it then and its certificate is marked for good.`;
}
let wasOpen = false;
function tickAlignment() {
  const el = document.getElementById("aligned");
  if (el && scene === 4 && sys) {
    const html = alignedLine(), open = html.startsWith("<b>");
    if (el.innerHTML !== html) el.innerHTML = html;
    el.classList.toggle("aligned--open", open);
    if (open && !wasOpen) buzz(60);
    wasOpen = open;
  }
  document.querySelectorAll<HTMLElement>("[data-ledger]").forEach((e) => {
    const left = ((Number(e.dataset.ledger) - clock.now()) * LEDGER_MS) / 1000;
    e.textContent = left > 0 ? clockText(left) : "now";
  });
}


/** `receipt`: what they have just had written here, with the link to see it. It stays until they move on. */
let claimState: { pending?: string; slow?: string; error?: string; receipt?: string } = {};
let unread = ""; // why the last read of the chain failed
function flagLine(): string {
  const s = sys!;
  if (claimState.pending) return `<span class="pending">${esc(claimState.pending)}</span>${claimState.slow ? `<p class="slow" role="status">${claimState.slow}</p>` : ""}`;
  const err = claimState.error ? ` <span class="err">${esc(claimState.error)}</span>` : "";
  if (disco === undefined) return unread ? `<span class="err">${esc(unread)}</span> Exploring still works.` : `<span class="pending">Reading Stellar</span>`;
  if (disco) {
    const { pilot, ledger, beacon, dedicatedTo, event } = disco, where = event ? ` at ${esc(event)},` : "";
    const days = beacon ? ` Its beacon shines for ${count(Math.round(beacon.daysLeft), "more day")}.` : "";
    const to = dedicatedTo ? ` Dedicated to ${esc(dedicatedTo)}.` : "";
    return pilot === myAddress()
      ? `${claimState.receipt ? `${claimState.receipt}<br>` : ""}Your flag flies here, planted${where} in ledger ${fmt(ledger)} for ${count(disco.points, "point")}.${to}${days}${err}`
      : `Discovered by <a href="#/sky/${esc(pilot)}">${esc(short(pilot))}</a>${where} in ledger ${fmt(ledger)}.${to}${days}${err}`;
  }
  return `No explorer has ever claimed ${esc(s.name)}. It is ${esc(s.star.rarity.toLowerCase())}, and worth ${count(points(s), "point")}. Claiming is free${wallet() ? "" : " and needs no wallet"}.${err}`;
}

function systemActions(): string {
  const main = disco === null && !claimState.pending
    ? `<button class="contact-button" data-act="claim">Claim this star</button>`
    : `<button class="contact-button" data-act="warp">Warp on</button>`;
  const dim = disco?.beacon && disco.beacon.brightness < 0.6 && !claimState.pending;
  return `${main}<span class="log__links">${disco === null && !claimState.pending ? (!myAddress() && canHaveWallet() ? link("walletclaim", "Claim with a wallet") : "") + link("warp", "Warp on") : ""}${disco ? link("certificate", "Certificate") : ""}${dim ? link("relight", "Relight its beacon") : ""}${link("prove", "Ask the chain")}${narrow() ? link("record", "Star record") : ""}${link("explore", "Explore in 3D")}${link("pilot", "Fly the lander")}${sys?.planets.length ? link("planets", "Planets") : ""}${link("almanac", "Alignments nearby")}${link("jump", "Jump to")}</span>`;
}

function rerenderSystem() {
  if (scene === 4 && sys) refreshLogParts(systemData(), systemActions());
}

/** Read from Stellar who holds this star. A failed read keeps what was read before. */
async function refreshDiscovery(tries = 4) {
  if (!sys) return;
  const at = sys;
  try {
    const d = await (await chain()).discovery(at);
    unread = "";
    if (sys === at) disco = d, stage.beacon.shine(d ? (d.beacon?.brightness ?? 1) : 0);
  } catch (e) {
    unread = friendly(e);
    if (sys === at && tries > 1) setTimeout(() => sys === at && scene === 4 && !claimState.pending && disco === undefined && void refreshDiscovery(tries - 1), 3000); // one lost answer is no reason to give up
  }
  rerenderSystem();
}

// ================= Act 4: flyby =================
async function flyby(i: number) {
  if (!sys) return;
  const s = sys, p = s.planets[i], visit = sceneVisit;
  focus = i;
  card(`${s.name} ${p.letter}`, p.typeName);
  await Promise.all([hideLog(), stage.flyTo(i, true)]);
  if (visit !== sceneVisit) return;
  // live: where the planet stands on its orbit in the current ledger
  const data = kv([
    ["Orbit", `${(p.orbitMAU / 1000).toFixed(3)} AU`],
    ["Now", `<span id="pAngle">—</span>`],
    ["Type", esc(p.typeName)],
    ["Size", `${(p.radiusCE / 100).toFixed(2)} × Earth`],
    ["Year", yearText(p.periodMDays)],
    ["Moons", `${p.moons}${p.rings ? " · rings" : ""}`],
    ["Zone", zoneOf(s, p)],
  ]);
  const last = i === s.planets.length - 1;
  const actions = last
    ? `<button class="contact-button" data-act="system">Back to ${esc(s.name)}</button><span class="log__links">${link("explore", "Explore in 3D")}${link("pilot", "Fly the lander")}</span>`
    : `<button class="contact-button" data-planet="${i + 1}">Next: ${esc(s.name)} ${s.planets[i + 1].letter}</button><span class="log__links">${link("explore", "Explore in 3D")}${link("pilot", "Fly the lander")}${link("system", `${esc(s.name)} system`)}</span>`;
  void showLog({ layout: "left", question: planetQuestion(p), lines: planetLines(s, p), data, actions });
}

async function pickPlanet(i: number) {
  if (!sys || busy) return;
  if (scene !== 5) {
    focus = i;
    return goTo(5, { force: true });
  }
  const visit = sceneVisit;
  busy = true;
  updateJourney();
  try {
    await flyby(i);
  } finally {
    if (visit === sceneVisit) {
      busy = false;
      updateJourney();
    }
  }
}

// ================= free 3D exploring (Arrival and Flyby) =================
/** restore: fly back to the view the log describes; false when a scene change takes over the camera */
function setExplore(on: boolean, restore = true) {
  if (on === exploring || !stage || (on && (!sys || (scene !== 4 && scene !== 5) || busy))) return;
  exploring = on;
  document.body.classList.toggle("exploring", on);
  syncShip();
  $("exploreHud").hidden = !on;
  stage.explore(on);
  if (on) {
    stage.setPanel(0);
    $("exploreName").textContent = scene === 5 && focus >= 0 ? planetTitle(focus) : `The ${sys!.name} system`;
    $("exploreExit").focus({ preventScroll: true });
  } else if (restore) {
    syncPanel();
    void (scene === 5 && focus >= 0 ? stage.flyTo(focus) : stage.overview());
  }
}
/** Pilot mode: fly the lander to the ring station and dock (ship.ts). Leaving it flies back to the view you came from. */
function setPilot(on: boolean, restore = true) {
  if (on === piloting || !stage || (on && (!sys || (scene !== 4 && scene !== 5) || busy || exploring))) return;
  piloting = on;
  document.body.classList.toggle("exploring", on); // the same chrome hides as in Explore
  syncShip();
  document.body.classList.toggle("piloting", on);
  if (on) $("pilotHud").hidden = false;
  else setTimeout(() => void (piloting || ($("pilotHud").hidden = true)), 400); // after the fade-out
  atControls(on);
  if (on) {
    hideDossier();
    stage.startPilot($("pilotHud"));
  } else {
    stage.stopPilot();
    showLanding(-1);
    if (restore) {
      if (scene === 4 && innerWidth > 760 && sys) showDossier(sys);
      syncPanel();
      void (scene === 5 && focus >= 0 ? stage.flyTo(focus) : stage.overview());
    }
  }
}
/** Touchdown: the planet's record in the pilot HUD, from its data and in its own voice. The film after a fresh landing shows
 *  it one part to a shot (ship.ts, `shot`); after that the parts stand together at the side. */
function showLanding(i: number, fresh = false) {
  const el = document.querySelector<HTMLElement>("#pilotHud [data-land]")!;
  const p = sys?.planets[i];
  el.hidden = !p;
  if (!p || !sys) return card("", ""); // lifting off: the title goes too
  const s = sys, name = `${s.name} ${p.letter}`, voice = planetLines(s, p);
  if (fresh) card(name, `Touchdown · ${p.typeName}`);
  const part = (n: number, over: string, head: string, facts: [string, string][]) => `<div class="landing" data-part="${n}">
    <p class="landing__over">${over}</p>
    <h3 class="landing__head">${[...head].map((c, i) => `<i style="--i:${i}">${c === " " ? "&nbsp;" : esc(c)}</i>`).join("")}</h3>
    <dl class="landing__facts">${facts.map(([k, v], i) => `<div style="--i:${i}"><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
    ${voice[n - 1] ? `<p class="landing__voice">${esc(spoken(voice[n - 1].text)).replace(/\n/g, " ")}</p>` : ""}</div>`;
  el.innerHTML = `<p class="landing__name"><i style="background:${p.color}"></i>${esc(name)}</p>`
    + part(1, "The planet", p.typeName, [["Radius", `${(p.radiusCE / 100).toFixed(2)} × Earth`]])
    + part(2, "One year here", yearText(p.periodMDays), [["Moons", String(p.moons)], ["Rings", p.rings ? "Yes" : "No"]])
    + part(3, "Distance from its star", au(p.orbitMAU), [["Zone", zoneOf(s, p)], ["Habitable", p.habitable ? "Yes" : "No"]]);
}
const planetTitle = (i: number) => `${sys!.name} ${sys!.planets[i].letter} · ${sys!.planets[i].typeName}`;
/** in explore mode a planet click flies there without leaving the mode; the log keeps its planet */
function visit(i: number) {
  if (!sys) return;
  titleIn($("exploreName"), planetTitle(i));
  void stage.flyTo(i);
}

// ================= detail lists and the Arrival star record =================
// Every value below comes from the star's data, the chain or the config; nothing is estimated.
const kv = (rows: [string, string][]) => `<ul class="log__list">${rows.map(([k, v]) => `<li><span class="k">${k}</span>${v}</li>`).join("")}</ul>`;
/** A planet's year from its period (milli-days), in days or Earth years. */
function yearText(md: number) {
  const days = md / 1000;
  const yrs = days / 365.25;
  return days < 730 ? `${days < 2 ? days.toFixed(1) : Math.round(days)} days` : `${yrs < 1000 ? yrs.toFixed(1) : fmt(Math.round(yrs))} Earth years`;
}
/** Figures for the star record worked out from the system's own data (nothing assumed beyond physics). */
function glanceHTML(s: System) {
  const ps = s.planets;
  if (!ps.length) return "";
  const giants = ps.filter((p) => p.type === "GasGiant" || p.type === "IceGiant").length;
  const inZone = ps.filter((p) => p.inHabitable).length, hab = ps.filter((p) => p.habitable).length;
  const moons = ps.reduce((n, p) => n + p.moons, 0);
  const ringed = ps.filter((p) => p.rings).map((p) => p.letter).join(", ");
  const big = ps.reduce((a, p) => (p.radiusCE > a.radiusCE ? p : a));
  const quick = ps.reduce((a, p) => (p.periodMDays < a.periodMDays ? p : a)), slow = ps.reduce((a, p) => (p.periodMDays > a.periodMDays ? p : a));
  const lightS = ((s.hzInnerMAU + s.hzOuterMAU) / 2000) * 499.005; // seconds for light to cross 1 AU
  const light = lightS < 120 ? `${Math.round(lightS)} s` : lightS < 3600 ? `${Math.round(lightS / 60)} min` : `${Math.floor(lightS / 3600)} h ${Math.round((lightS % 3600) / 60)} min`;
  return `<p class="dossier__k">At a glance</p>
    <dl class="dossier__facts">
      <dt>Rocky · giant</dt><dd>${ps.length - giants} · ${giants}</dd>
      <dt>In habitable zone</dt><dd>${inZone}${inZone ? ` · ${hab} habitable` : ""}</dd>
      <dt>Moons, all planets</dt><dd>${fmt(moons)}</dd>
      <dt>Rings</dt><dd>${ringed || "none"}</dd>
      <dt>Largest</dt><dd>${big.letter} · ${(big.radiusCE / 100).toFixed(2)} × Earth</dd>
      <dt>Shortest year</dt><dd>${quick.letter} · ${yearText(quick.periodMDays)}</dd>
      <dt>Longest year</dt><dd>${slow.letter} · ${yearText(slow.periodMDays)}</dd>
      <dt>Starlight to the zone</dt><dd>${light}</dd>
    </dl>`;
}
const au = (m: number) => `${(m / 1000).toFixed(m < 100 ? 3 : m < 10_000 ? 2 : 1)} AU`;
const xSun = (m: number) => { const v = m / 1000; return `${v >= 100 ? fmt(Math.round(v)) : v >= 10 ? v.toFixed(1) : v.toFixed(v < 0.1 ? 3 : 2)} × Sun`; };
const narrow = () => innerWidth < 1400; // too small for the star record beside the planets: it opens from a link instead
const zoneOf = (s: System, p: Planet) =>
  p.inHabitable ? "Habitable zone" : p.orbitMAU < s.hzInnerMAU ? "Closer in than the habitable zone" : p.orbitMAU > s.frostMAU ? "Beyond the frost line" : "Past the habitable zone";

/** Planets around a star, as "5 · 1 habitable". */
const planetCount = (s: System) => {
  const hab = s.planets.filter((p) => p.habitable).length;
  return `${s.planets.length}${hab ? ` · ${hab} habitable` : ""}`;
};
const CLASS_LETTER = "OBAFGKM";
function missionData() {
  return kv([
    ["Grid", `±${fmt(COORD_MAX)} × ±${fmt(COORD_MAX)}`],
    ["Network", clock.online ? NETWORK.name : "offline"],
    ["Ledger", `<span class="live-block">—</span>`],
    ["Planet day", "1 ledger"],
    ["First stop", `${esc(target.name)} · ${esc(target.star.kind)}`],
    ["Its planets", planetCount(target)],
  ]);
}
/** Counted from the stars actually drawn: the class mix, and the target's nearest neighbour. */
function galaxyData(s: System, stars: StarPoint[]) {
  const by = Array.from(CLASS_LETTER, () => 0);
  stars.forEach((p) => p.cls >= 0 && p.cls < 7 && by[p.cls]++);
  const common = by.indexOf(Math.max(...by));
  const rare = by.reduce((r, n, i) => (n > 0 && (r < 0 || n < by[r]) ? i : r), -1);
  const near = stars.reduce((d, p) => (p.x === s.x && p.y === s.y ? d : Math.min(d, Math.hypot(p.x - s.x, p.y - s.y))), Infinity);
  return kv([
    ["Target", `${esc(s.name)} · ${s.x}, ${s.y}`],
    ["Star", `${esc(s.star.spectral)} · ${esc(s.star.kind)}`],
    ["From centre", `${fmt(Math.round(Math.hypot(s.x, s.y)))} grid units`],
    ["Stars in view", fmt(stars.length)],
    ...(stars.length ? [
      ["Most common", `class ${CLASS_LETTER[common]} · ${Math.round((by[common] / stars.length) * 100)}%`],
      ["Rarest", `class ${CLASS_LETTER[rare]} · ${fmt(by[rare])}`],
    ] as [string, string][] : []),
    ...(isFinite(near) ? [["Nearest neighbour", `${near < 10 ? near.toFixed(1) : fmt(Math.round(near))} grid units`] as [string, string]] : []),
  ]);
}
function jumpData(from: System | null, to: System) {
  return kv([
    ["From", from ? `${esc(from.name)} · ${from.x}, ${from.y}` : "the galactic map"],
    ["To", `${esc(to.name)} · ${to.x}, ${to.y}`],
    ...(from ? [["Distance", `${fmt(Math.round(Math.hypot(to.x - from.x, to.y - from.y)))} grid units`] as [string, string]] : []),
    ["Star ahead", `${esc(to.star.spectral)} · ${fmt(to.star.tempK)} K`],
    ["Planets ahead", planetCount(to)],
    ["Moons ahead", fmt(to.planets.reduce((n, p) => n + p.moons, 0))],
  ]);
}

/** The system on one line, log scale: star, habitable zone, frost line, each planet sized by radius. */
function zoneMap(s: System) {
  const orbits = s.planets.map((p) => p.orbitMAU);
  const lo = Math.log(Math.min(s.hzInnerMAU, ...orbits) * 0.6), hi = Math.log(Math.max(s.frostMAU, ...orbits) * 1.3);
  const x = (m: number) => 14 + ((Math.log(m) - lo) / (hi - lo)) * 236;
  const dots = s.planets.map((p, i) => {
    const r = Math.min(7, 2.2 + Math.sqrt(p.radiusCE / 100) * 1.5);
    return `<circle data-planet="${i}" cx="${x(p.orbitMAU).toFixed(1)}" cy="24" r="${r.toFixed(1)}" fill="${p.color}"${p.habitable ? ' class="hab"' : ""}><title>${esc(s.name)} ${p.letter}</title></circle>`;
  }).join("");
  return `<svg class="zonemap" viewBox="0 0 260 44" role="img" aria-label="Map of the ${esc(s.name)} system from the star outward">
    <circle cx="0" cy="24" r="9" fill="${s.star.color}" />
    <rect class="zonemap__hz" x="${x(s.hzInnerMAU).toFixed(1)}" y="8" width="${(x(s.hzOuterMAU) - x(s.hzInnerMAU)).toFixed(1)}" height="32" />
    <line class="zonemap__frost" x1="${x(s.frostMAU).toFixed(1)}" x2="${x(s.frostMAU).toFixed(1)}" y1="6" y2="42" />
    <text x="${(x(s.frostMAU) + 3).toFixed(1)}" y="12">frost</text>
    <line class="zonemap__axis" x1="10" x2="252" y1="24" y2="24" />${dots}
  </svg>`;
}

function dossierHTML(s: System) {
  const st = s.star, extras = [s.belt && "asteroid belt", s.comet && "comet"].filter(Boolean).join(", ");
  const roster = s.planets.map((p, i) => `<li><button data-planet="${i}"><span class="roster__l">${p.letter}</span><span class="roster__t">${esc(p.typeName)}</span><span class="roster__o">${au(p.orbitMAU)}</span><small class="roster__d">${(p.radiusCE / 100).toFixed(1)} × Earth · ${p.moons} ${p.moons === 1 ? "moon" : "moons"}${p.rings ? " · rings" : ""}</small>${p.habitable ? "<em>habitable</em>" : ""}</button></li>`).join("");
  const on = (k: "orbits" | "zone" | "labels", label: string) => `<button data-layer="${k}" aria-pressed="${stage.layers[k]}">${label}</button>`;
  return `<p class="dossier__k">Star record · ${s.x}, ${s.y}</p>
    <h3 class="dossier__name"><i style="background:${st.color}"></i>${esc(s.name)}</h3>
    <dl class="dossier__facts">
      <dt>Class</dt><dd>${esc(st.spectral)} · ${esc(st.kind)}</dd>
      <dt>Rarity</dt><dd>${esc(st.rarity)} · ${count(points(s), "point")}</dd>
      <dt>Surface</dt><dd>${fmt(st.tempK)} K</dd>
      <dt>Mass</dt><dd>${xSun(st.massMS)}</dd>
      <dt>Brightness</dt><dd>${xSun(st.lumMS)}</dd>
      <dt>Radius</dt><dd>${xSun(st.radiusMS)}</dd>
      <dt>Habitable zone</dt><dd>${au(s.hzInnerMAU).slice(0, -3)}–${au(s.hzOuterMAU)}</dd>
      <dt>Frost line</dt><dd>${au(s.frostMAU)}</dd>
      <dt>Also here</dt><dd>${extras || "—"}</dd>
    </dl>
    ${zoneMap(s)}
    ${glanceHTML(s)}
    <p class="dossier__k">Planets · ${s.planets.length}</p>
    <ol class="roster">${roster}</ol>
    <p class="dossier__k">Show</p>
    <div class="dossier__layers">${on("orbits", "Orbits")}${on("zone", "Habitable zone")}${on("labels", "Labels")}</div>`;
}
function showDossier(s: System) {
  if (narrow()) return; // opened from the "Star record" link instead
  const d = $("dossier");
  d.innerHTML = dossierHTML(s);
  d.classList.add("dossier--on");
  syncPanel();
}
function hideDossier() {
  $("dossier").classList.remove("dossier--on");
  syncPanel();
}

// ================= Act 7: explorers =================
const DAYS = 6; // how far back the hall looks: Stellar forgets announcements after a week
/** The last days' claims, read once in a while. */
let newsAt = -Infinity, newsRead: Promise<News[]> | null = null;
function news(): Promise<News[]> {
  if (!newsRead || performance.now() - newsAt > 60_000) {
    newsAt = performance.now();
    newsRead = chain().then((c) => c.news(DAYS));
    newsRead.catch(() => (newsRead = null));
  }
  return newsRead;
}
/** The boards of the hall, and the player's own logbook. Every claim also shines on the map. */
async function hall() {
  const visit = sceneVisit;
  try {
    const c = await chain(), me = myAddress();
    const [claims, mine] = await Promise.all([news(), me ? c.pilot(me) : null]);
    if (visit !== sceneVisit) return;
    stage.showExplored(claims.map((f) => ({ ...f, color: f.pilot === me ? "#ffb84d" : "#fffaf2" })), []);
    const crews = new Map<string, { stars: number; points: number }>();
    for (const f of claims) {
      const p = crews.get(f.pilot) ?? { stars: 0, points: 0 };
      crews.set(f.pilot, { stars: p.stars + 1, points: p.points + f.points });
    }
    const who = (a: string) => (a === me ? "You" : short(a)), name = (p: Place) => cosmos.systemAt(p.x, p.y)?.name ?? spot(p);
    const top = [...crews].sort(([, a], [, b]) => b.points - a.points).slice(0, 5);
    refreshLogParts(
      `${kv([["Recorded on", NETWORK.name], ["Ledger", `<span class="live-block">—</span>`], [`Stars claimed, last ${DAYS} days`, fmt(claims.length)]])}<div class="log__hall">${
        hallList("Latest discoveries", claims.slice(0, 5).map((f) => [name(f), count(f.points, "point"), who(f.pilot)]), "No discoveries yet. Be the first.")}${
        hallList("Leading explorers", top.map(([a, p], i) => [`${i + 1}`, who(a), count(p.stars, "star"), count(p.points, "point")]), "Nobody yet.")}${
        hallList("Your logbook", mine?.stars ? [[count(mine.stars, "star"), count(mine.points, "point"), `latest: ${name(mine.home!)}`]] : [], "Empty. Claim a star to start it.")}</div>`,
      `<a class="contact-button" href="#/organise">Host a star hunt</a><span class="log__links">${link("joinhunt", "Join a hunt")}${out(about(CONTRACT), "The contract")}</span>`,
    );
  } catch (e) {
    if (visit === sceneVisit) refreshLogParts(`<p class="log__text"><span class="err">${esc(friendly(e))}</span></p>`, "");
  }
}

async function explorers(from: number, here: () => boolean) {
  const at = sys ?? target;
  const stars = cosmos.areaStars(at.x - 90, at.y - 90, 180, 180); // before the freeze, so the wipe starts clean
  const show = () => {
    stage.showGalaxy(stars, at.x, at.y, 0.9);
    void stage.galaxyFlight(30, true);
  };
  const fading = hideLog();
  if (from === CUT) show(), void reveal(); // it is dark already
  else {
    await sleep(reducedMotion ? 0 : 220);
    if (!here()) return;
    await wipe("side", show, here);
  }
  await fading;
  if (!here()) return;
  void showLog({ layout: "left", question: QUESTIONS.explorers, lines: [HALL_LINE], data: `<p class="log__text"><span class="pending">Reading Stellar</span></p>` });
  void hall(); // however long Stellar takes, the way on is open
}

/** The star the title's first jump goes to, with the map of its system. */
function showTarget() {
  titleIn($("olTarget"), target.name);
  $("olTarget").style.setProperty("--star", target.star.color);
  $("olTargetSub").textContent = `${target.star.spectral} ${target.star.kind} · ${target.planets.length} ${target.planets.length === 1 ? "planet" : "planets"} · ${target.x}, ${target.y}`;
  $("olMap").innerHTML = zoneMap(target);
}

/** The newest claim on the chain, on the title. */
async function latestDiscovery() {
  try {
    const [d] = await (await chain()).news(0.5), star = d && cosmos.systemAt(d.x, d.y);
    if (!star) return;
    const { x, y } = await patchFor(DAILY, titleOf(dayAt(now())));
    if (Math.max(Math.abs(star.x - x), Math.abs(star.y - y)) <= REACH) return; // it could give away today's hidden star
    $("olDisco").textContent = star.name;
    $("olDiscoSub").textContent = `by ${d.pilot === myAddress() ? "you" : short(d.pilot)} · ledger ${fmt(d.ledger)}`;
    $("olDiscoCell").hidden = false;
  } catch { /* the title stays as it is */ }
}

/** Rows of the chain's records, as short lines inside the log. */
function hallList(title: string, rows: string[][], empty: string) {
  return `<ul class="log__list"><li><span class="k">${esc(title)}</span></li>${
    rows.length ? rows.map((r) => `<li>${r.map(esc).join("<span class=\"k\"> · </span>")}</li>`).join("") : `<li>${esc(empty)}</li>`
  }</ul>`;
}

// ================= certificates =================
/** A star's certificate of discovery, as the contract draws it. */
async function certificateModal(s: System, fresh = false) {
  const at = spot(s);
  const shown = fresh ? 0 : openModal("Certificate", `<span class="pending">Asking the contract to draw it</span>`);
  if (scene === 0) (target = s), showTarget(); // opened from a link: the journey goes to its star
  let html: string, src: string | null = null;
  try {
    const c = await chain(), [drawn, d] = await Promise.all([c.certificate(s), c.discovery(s)]), mine = !!d && d.pilot === myAddress();
    src = drawn && (await dressed(drawn));
    if (fresh && !src) return; // Stellar has not caught up yet: the star's page keeps the link
    html = src
      ? `<div id="certAt"></div><div class="cert__acts"><button class="contact-button" data-act="savecert" data-at="${esc(s.name)}">Save picture</button><button class="contact-button" data-act="copycert" data-at="${at}">Copy link</button></div><div class="log__links pc__links">${mine && !d.dedicatedTo ? `<button class="log__link" data-act="dedicate" data-at="${at}">Dedicate it</button>` : ""}${mine ? `<a class="log__link" href="#/sky">Your sky</a>` : ""}${
        sys === s ? "" : `<button class="log__link" data-act="warp" data-at="${at}">Visit ${esc(s.name)}</button>`}</div><p class="note">${fresh ? "Yours for good. " : ""}The contract drew this itself, planets and all, as they stood at that moment. It is a token (SEP-50) that can never be sold or moved.</p>`
      : `<p>Nobody has claimed ${esc(s.name)} yet. The first to do so gets its certificate.</p><div class="log__actions"><button class="contact-button" data-act="warp" data-at="${at}">Fly there</button></div>`;
  } catch (e) {
    if (fresh) return; // the claim is safe on the chain, and the star's page keeps the link
    html = `<p class="form-err">${esc(friendly(e))}</p>`;
  }
  if (!(fresh ? sys === s && !busy && !modal.open : still(shown))) return;
  openModal(fresh ? `${s.name} is yours` : "Certificate", html);
  if (src) modal.style.setProperty("--star", s.star.color), $("certAt")?.replaceWith(floating(src, `Certificate of discovery for ${s.name}`, s.star.color));
}
async function saveCertificate(star: string, btn: HTMLElement) {
  try {
    const url = URL.createObjectURL(await pngOf(modal.querySelector<HTMLImageElement>(".cert")!.src));
    Object.assign(document.createElement("a"), { href: url, download: `yonder-${star.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    btn.textContent = "Picture saved";
  } catch {
    btn.textContent = "Your browser can't save it";
  }
}

/** Dedicate a star of theirs to someone, then show the certificate that says so. */
async function dedicateModal(s: System) {
  if (sys && spot(sys) === spot(s)) s = sys;
  const c = await chain();
  openModal(`Dedicate ${s.name}`, `<p>For a person, a day, a memory. You discovered it, so the words are yours.</p>`);
  $("modalBody").append(dedication(c, s, () => {
    void certificateModal(s);
    if (sys === s) void refreshDiscovery();
  }));
  modal.querySelector("input")!.focus();
}

/** What lines up soon around here, that nobody has claimed yet. */
async function almanacModal() {
  const title = "Planets in line";
  const shown = openModal(title, `<span class="pending">Working out the orbits</span>`);
  await sleep(50); // the dialog first: this takes a moment
  if (!clock.ledger) return openModal(title, `<p class="form-err">The time there isn't known yet. Check your connection and try again.</p>`);
  const { soon, rare, best } = almanac(cosmos, sys ?? target, clock.now());
  const some = [...soon.slice(0, 80), ...rare.slice(0, 80), ...best.slice(0, 40)];
  const taken = await (await chain()).claimed(some.map((s) => s.star)).catch(() => new Set<string>());
  if (!still(shown)) return;
  const free = (list: Coming[], n: number) => apart(list.filter((c) => !taken.has(spot(c.star))), n);
  const rows = (list: Coming[]) => list.map((c) => `<li><button data-act="warp" data-at="${spot(c.star)}"><i style="background:${c.star.star.color}"></i><b>${esc(c.star.name)}</b><span>${c.planets} of ${c.star.planets.length} planets</span><time data-ledger="${c.ledger}"></time></button></li>`).join("");
  const top = free(best, 2), rarely = rows([...free(rare, 4 - top.length), ...top]);
  openModal(title, `<p>One planet day passes with every Stellar ledger, about ${LEDGER_MS / 1000} seconds. Claim a star within a minute of its planets lining up, and the contract marks its certificate for good.</p>
    <h3>Soonest near here</h3><ul class="almanac">${rows(free(soon, 5))}</ul>${rarely ? `<h3>Rare: four or more, in the next 12 hours</h3><ul class="almanac">${rarely}</ul>` : ""}
    <p class="note">Nobody has claimed these yet. The contract works out every orbit itself, so there is nothing to fake.</p>`);
  tickAlignment();
}

/** A link to a star (#x,y), a name's star (#name=…) or a star's certificate (#cert=x,y). `fresh`: it came while the page was open. */
function linked(fresh = false) {
  const there = fresh && targetFromHash();
  if (there) return scene === 0 ? ((target = there), showTarget()) : scene === 3 && busy ? undefined : (modal.close(), warpTo(there));
  const cert = location.hash.match(/^#cert=(-?\d{1,7}),(-?\d{1,7})$/), star = cert && cosmos.systemAt(+cert[1], +cert[2]);
  if (star) return void certificateModal(star);
  if (location.hash === "#why") return void whyModal();
  const name = location.hash.match(/^#name=(.+)$/)?.[1];
  if (name) try { mineModal(decodeURIComponent(name), true); } catch { /* a broken link: the title is fine as it is */ }
}
const copyHash = (hash: string, btn: HTMLElement) => copyLink(btn, `${location.origin}${location.pathname}#${hash}`);

// ================= warps =================
function brightestNear(cx: number, cy: number, r = 24) {
  const stars = cosmos.areaStars(cx - r, cy - r, r * 2, r * 2);
  stars.sort((a, b) => a.cls - b.cls || Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy));
  return stars;
}
/** Where the game itself sends you: the brightest star nearby with a full sky of planets. Any star can still be reached by its coordinates. */
function goodStop(cx: number, cy: number, r?: number): System | null {
  for (const p of brightestNear(cx, cy, r)) {
    const s = cosmos.systemAt(p.x, p.y);
    if (s && s.planets.length >= 5) return s;
  }
  return null;
}
function randomTarget(): System {
  for (let k = 0; k < 40; k++) {
    const s = goodStop(Math.round((Math.random() * 2 - 1) * (COORD_MAX - 64)), Math.round((Math.random() * 2 - 1) * (COORD_MAX - 64)));
    if (s) return s;
  }
  throw new Error("no stars found");
}
/** The first jump: Miyoul, a star with eight planets. Many stars share the name; this is the one at these coordinates. */
const HOME_STAR = [117781, 138127] as const;
let freed: Promise<void> | undefined;
/** Once somebody has claimed Miyoul, the first jump goes to a star that is still free, so that a newcomer can claim where they land. */
async function freeTarget() {
  const first = target;
  try {
    const others = [...NAMED.map(([x, y]) => cosmos.systemAt(x, y)!), ...Array.from({ length: 5 }, randomTarget)].filter((s) => spot(s) !== spot(first)), taken = await (await chain()).claimed([first, ...others]);
    const free = taken.has(spot(first)) && others.find((s) => !taken.has(spot(s)));
    if (free && scene < 2 && target === first) (target = free), showTarget();
  } catch { /* Miyoul it is */ }
}
/** Straight to the star. On the title it first gives Stellar a moment to say which one is still free. */
async function skip() {
  if (scene === 0) await Promise.race([freed, wait(1500)]);
  if (scene < 3) void goTo(4, { force: true });
}
/** The next star: a short way on. */
function randomNear(): System {
  if (!sys) return randomTarget();
  for (let k = 0; k < 40; k++) {
    const a = Math.random() * Math.PI * 2, d = 200 + Math.random() * 4000;
    const s = goodStop(Math.round(sys.x + Math.cos(a) * d), Math.round(sys.y + Math.sin(a) * d), 16);
    if (s && spot(s) !== spot(sys)) return s;
  }
  return randomTarget();
}
function targetFromHash(): System | null {
  const m = location.hash.match(/^#(-?\d+),(-?\d+)$/);
  if (!m || Math.abs(+m[1]) > COORD_MAX || Math.abs(+m[2]) > COORD_MAX) return null;
  return cosmos.systemAt(+m[1], +m[2]);
}
/** warp to another star: the Jump scene, then arrival */
function warpTo(s: System) {
  target = s;
  claimState = {};
  goTo(3, { force: true });
}

// ================= claim (Act 5) =================
/** Do something that Stellar records, with the player's account, showing each step under the narration. */
async function record(work: (c: Chain, say: (doing: string) => void) => Promise<void>) {
  if (!sys || claimState.pending) return;
  const mine = (claimState = { pending: "Calling Stellar" } as typeof claimState);
  const say = (doing: string) => ((mine.pending = doing), rerenderSystem());
  say(mine.pending!);
  const fine = whenSlow((words) => ((mine.slow = words), rerenderSystem()));
  try {
    await work(await chain(), say);
  } catch (e) {
    mine.error = friendly(e);
  }
  fine();
  mine.pending = undefined;
  void refreshDiscovery();
}
const claim = () => record(async (c, say) => {
  const s = sys!;
  const receipt = await ignite(stage, async () => {
    const key = await account(c, say);
    updateWallet();
    say("Writing your name on it");
    return c.claim(key, s);
  });
  const d = await c.discovery(s);
  if (sys !== s || scene !== 4 || !d) return;
  disco = d;
  claimState = { receipt: `Written to Stellar in ${receipt.seconds.toFixed(1)} seconds. ${out(c.link(receipt), "See it", "")}` };
  void showLog({ layout: "left", bright: true, lines: [claimLine(s, d.ledger)], data: systemData(), actions: systemActions() })
    .then((heard) => { if (heard && sys === s && !piloting && !exploring) void certificateModal(s, true); });
});
/** Stellar puts records to sleep that nobody renews, and lets anyone renew any of them: here, a star's beacon. */
const relight = () => record(async (c, say) => {
  const s = sys!;
  await ignite(stage, async () => {
    const key = await account(c, say);
    updateWallet();
    say("Relighting its beacon");
    return c.relight(key, s);
  });
  const d = await c.discovery(s);
  if (sys !== s) return;
  disco = d;
});

// ================= wallet & dialogs =================
const modal = $<HTMLDialogElement>("modal");
let dialog = 0;
/** Shows a dialog, and returns its number: an answer that comes later should first ask if it is `still` the one showing. */
function openModal(title: string, html: string) {
  $("modalBody").innerHTML = `<div class="m-head"><h2>${esc(title)}</h2><button class="m-close" data-act="close">Close ✕</button></div>${html}`;
  if (!modal.open) modal.showModal(), raiseCursor();
  return ++dialog;
}
const still = (n: number) => modal.open && n === dialog;

/** Have the contract work out this star from scratch, and set its answer beside the browser's. */
async function proofModal(s: System) {
  const here = rows(asTold(s));
  openModal("Ask the chain", `<p>No star is stored anywhere. Your browser worked out ${esc(s.name)} from its coordinates, ${s.x}, ${s.y}. Now the contract on Stellar does the same.</p><div id="proof"></div>
    <p class="note">Free, and no account needed. The call was star(${s.x}, ${s.y}) on ${out(about(CONTRACT), "this contract", "")}</p>`);
  const el = $("proof"), t0 = performance.now(), key = (r?: Row) => JSON.stringify(r?.values);
  const table = (there?: Row[]) => `<table class="proof"><thead><tr><td></td><th scope="col">Your browser</th><th scope="col">Stellar</th></tr></thead><tbody>${
    here.map((r, i) => {
      const t = there?.[i], same = key(t) === key(r);
      return `<tr${there ? ` class="${same ? "same" : "differs"}" style="--i:${i}"` : ""}><th scope="row">${esc(r.label)}</th><td>${esc(r.text)}</td><td>${there ? `${esc(t?.text ?? "missing")}<span class="proof__mark">${same ? "✓" : "✗ differs"}</span>` : "…"}</td></tr>`;
    }).join("")}</tbody></table>`;
  el.innerHTML = `<p role="status"><span class="pending">Asking Stellar</span></p>${table()}`;
  const showing = () => modal.open && el.isConnected; // closed, or another dialog opened, while the chain was answering
  try {
    const told = await (await chain()).star(s);
    if (!showing()) return;
    if (!told) throw new Refusal(1);
    const theirs = rows(told), off = differences(here, theirs), all = here.flatMap((r) => r.values).length;
    el.innerHTML = `<p class="proof__sum" role="status">${off ? `${off} of ${all} values differ.` : `All ${all} values match.`} <small>Answered in ${((performance.now() - t0) / 1000).toFixed(1)} s</small></p>${table(theirs)}`;
  } catch (e) {
    if (showing()) el.innerHTML = `<p class="form-err" role="status">${esc(friendly(e))}</p>`;
  }
}

function updateWallet() {
  $("walletBtn").textContent = myAddress() ? short(myAddress()) : canHaveWallet() ? "Connect a wallet" : "No wallet needed";
  $("walletBtn").title = wallet() ? "Your wallet" : myAddress() ? `Your guest account${canHaveWallet() ? ", or connect a wallet" : ""}` : "How you play";
  $("walletBtn").classList.toggle("linked", !!wallet());
  $("skyLink").hidden = !myAddress();
}
async function connectWallet() {
  modal.close();
  const { connect } = await import("./connect.ts"), chosen = await connect();
  updateWallet();
  if (scene === 4) rerenderSystem();
  return chosen;
}
/** Says so if the wallet can't sign for this account just now. */
async function checkWallet(own: string) {
  const n = dialog, there = await installed(), [right, now] = there ? await Promise.all([rightNetwork(), current()]) : [true, ""];
  if (!still(n)) return;
  $("walletNow").textContent = !there ? `${WALLET} is not answering in this browser. Check that it is turned on.` : !right ? `${WALLET} is on another network now. Switch it to Test Net before you claim anything.`
    : now && now !== own ? `${WALLET} is on another account now, ${short(now)}. Switch back there, or disconnect here and connect again.` : "";
}
const badges = () => `<p class="medals__t">Mission badges</p>${cabinet()}<p class="note">For flying the lander. They are kept in this browser, not on Stellar.</p>`;
/** Two ways to play. A phone has only the first. */
const ways = () => `<div class="ways"><section><h3>Play as a guest</h3><p>Nothing to install. When you claim your first star, this browser makes you an account on Stellar's test network and fills it with free test money.</p><button class="contact-button" data-act="close">Play as a guest</button></section>
    <section><h3>Use your own wallet</h3><p>Play as your own Stellar account, with the ${WALLET} wallet. It asks you before it signs anything.</p><button class="contact-button" data-act="connect">Connect a wallet</button></section></div>
    <p class="note">Both can do everything here. A guest is quicker, since nothing stops to ask. Either way the money is test money, with no value.</p>`;
async function walletClick() {
  const me = myAddress(), own = wallet();
  if (!me) return openModal(canHaveWallet() ? "How will you play?" : "No wallet needed", `${canHaveWallet() ? ways() : `<p>Everything here is free to explore. When you claim your first star, this browser makes you a guest account on Stellar's test network and fills it with free test money.</p>
    <p class="note">The account's key stays in this browser. Test money has no value, so there is nothing to lose. Never keep real money in it. On a computer you can also connect a wallet.</p>`}
    <div class="log__actions"><button class="log__link" data-act="bring">Bring an account from another device</button></div>${badges()}`);
  if (own) openModal(kept() ? "Your account" : "Your wallet", `<p class="address">${esc(me)}</p><p id="mine"><span class="pending">Reading Stellar</span></p><p class="note" id="walletNow"></p>
    <p class="note">${kept() ? `It began as a guest account, and your ${WALLET} wallet ${esc(short(own))} keeps it now, on ${NETWORK.name}.` : `Connected with ${WALLET}, on ${NETWORK.name}. The wallet keeps your key.`} It asks you before it signs anything. ${out(about(me), "See it on Stellar", "")}</p>
    <div id="held"></div>
    <div class="log__actions"><a class="log__link" href="#/sky">See your sky</a><button class="log__link" data-act="takein">Take in a guest account</button><button class="log__link" data-act="disconnect">Disconnect${hasGuest() ? ", and play as a guest again" : ""}</button></div>${badges()}`), void checkWallet(own), void listHeld(own, me);
  else openModal("Your guest account", `<p class="address">${esc(me)}</p><p id="mine"><span class="pending">Reading Stellar</span></p>
    <p class="note" id="made">Made by this browser on ${NETWORK.name}. Its key stays here, and its money has no value. ${out(about(me), "See it on Stellar", "")}</p>
    <div id="keeping"><div class="ways"><section><h3>Keep this account</h3><p>Hand it to your own wallet, and it outlives this browser. Same address, same stars.</p><button class="contact-button" data-act="keep">Keep it</button></section>
    ${canHaveWallet() ? `<section><h3>Use another account</h3><p>Play as your wallet's own account. This guest stays here, and comes back when you disconnect.</p><button class="contact-button" data-act="connect">Connect a wallet</button></section>` : ""}</div></div>
    <div class="log__actions"><a class="log__link" href="#/sky">See your sky</a><button class="log__link" data-act="carry">Use it on another device</button><button class="log__link" data-act="bring">Bring one here</button></div>${badges()}`);
  if (!own && handedOver()) void sayKept(me);
  const say = (html: string) => modal.open && document.getElementById("mine") && ($("mine").innerHTML = html);
  try {
    const p: Pilot = await (await chain()).pilot(me);
    say(p.stars ? `${count(p.stars, "star")} claimed, ${count(p.points, "point")}. Your latest is ${esc(cosmos.systemAt(p.home!.x, p.home!.y)!.name)}. <button class="log__link" data-act="warp" data-at="${spot(p.home!)}">Fly there</button>` : "You have not claimed a star yet.");
  } catch (e) {
    say(`<span class="err">${esc(friendly(e))}</span>`);
  }
}
/** A guest account that a wallet has taken over since. Its stars can still be looked at from here. */
async function sayKept(me: string) {
  const n = dialog, [keys] = await (await chain()).keys([me]).catch(() => [null]);
  if (!still(n) || keys?.own !== false) return;
  $("made").innerHTML = `Your wallet ${esc(short(keys.others[0] ?? ""))} keeps this account now, so this browser can't sign for it any more. Play as it on the computer with your wallet. ${out(about(me), "See it on Stellar", "")}`;
  $("keeping").innerHTML = `<div class="ways"><section><h3>Play here again</h3><p>This browser can make a new guest account whenever you like.</p><button class="contact-button" data-act="newguest">Start a new guest account</button></section></div>`;
  modal.querySelector<HTMLElement>('[data-act="carry"]')!.hidden = true; // its old key is no use anywhere
}
/** The accounts a wallet can play as: its own, and those handed to it. */
async function listHeld(own: string, me: string) {
  const n = dialog, held = await (await chain()).heldBy(own).catch(() => []);
  const others = [own, ...held.filter((a) => !a.keys.own).map((a) => a.address)].filter((a) => a !== me);
  if (still(n) && others.length) $("held").innerHTML = `<p class="note">Your wallet also signs for ${others.length === 1 ? "this account" : "these accounts"}:</p>
    <div class="log__actions">${others.slice(0, 8).map((a) => `<button class="log__link" data-act="playas" data-at="${esc(a)}">${esc(short(a))}${a === own ? ", its own" : ""}</button>`).join("")}</div>`;
}
/** Runs a dialog that may change who plays here. */
async function keeping(run: (m: typeof import("./keep.ts"), c: Chain) => Promise<unknown>) {
  modal.close();
  const [m, c] = await Promise.all([import("./keep.ts"), chain()]), done = await run(m, c);
  updateWallet();
  if (scene === 4) rerenderSystem();
  if (done) void walletClick();
}
/** The account is a key in this browser. A code carries it: nothing is sent anywhere. */
async function carryModal() {
  const code = carried(), link = `${location.origin}${location.pathname}#/carry/${code}`;
  const { toDataURL } = await import("qrcode");
  openModal("Use it on another device", `<p>Scan this with your other phone or computer. Both will then share the account and its stars.</p>
    <img class="carry" src="${await toDataURL(link, { margin: 1, width: 420 })}" alt="A code holding your account's key">
    <p class="note">Anyone who sees this code can use the account, so don't post a picture of it. It is also the only way back if this browser's data is ever cleared: keep it somewhere safe. Your Daily Star results stay on this device.</p>
    <div class="log__actions"><button class="log__link" data-act="copykey">Copy the code instead</button></div>`);
}
/** Takes in an account, from a scanned code or a pasted one. */
function bringModal(code = "") {
  const mine = myAddress();
  openModal("Bring an account here", `<form>${code ? `<p>Use the account from your other device in this browser?</p><input type="hidden" name="code" value="${esc(code)}">`
    : `<label class="f"><span>The code from your other device</span><input class="f" name="code" required autocomplete="off" spellcheck="false"></label>`}
    ${mine ? `<p class="note">It takes the place of ${esc(short(mine))}, ${wallet() ? "your wallet, which stays yours" : "the account in this browser now"}.</p>` : ""}
    <p class="note">Only do this with your own code. Never paste a key that holds real money.</p><p class="form-err" id="bringErr"></p><div class="log__actions"><button class="contact-button">Use it here</button></div></form>`);
  modal.querySelector("form")!.addEventListener("submit", (e) => {
    e.preventDefault();
    const typed = String(new FormData(e.target as HTMLFormElement).get("code")).trim().split("/").at(-1)!;
    try {
      adopt(typed);
      useWallet(null);
    } catch {
      return void ($("bringErr").textContent = "That is not a Yonder account code. It starts with S and has 56 letters and numbers.");
    }
    updateWallet();
    void walletClick();
  });
}
const whyModal = () => openModal("Why Stellar", why());
function howModal() {
  openModal("How to play", `<p><b>Explore.</b> Scroll or press the down arrow to travel. At a star, fly the lander, visit its planets, or claim it: the first to claim a star is its discoverer for good.</p>
    <p><b>Hunt.</b> In a star hunt, an organiser hides a prize at one star. Everyone in the room scans a code, works out the clue and races to find it. The contract pays each finder at once, and the stars everyone claims stay on the <a class="log__link" href="#/events">map of events</a>.</p>
    <p><b>Meet.</b> In a hunt, two people can join their stars: one shows a code, the other scans it, and both sign. The lines show who met whom. In some hunts each of you holds one piece of the clue, and meeting is how you see the rest.</p>
    <p><b>Keep it.</b> A guest account lives in one browser. Tap your account at the top right to hand it to your own wallet: the same address and stars, with a new key.</p>
    <p><b>Come back.</b> Every day one star is hidden for the whole world to find, in six jumps. <a class="log__link" href="#/daily">Play the Daily Star</a></p>
    <p><b>Look up.</b> Every shooting star is a real transaction on Stellar, seconds old. A long golden one is somebody claiming a star in Yonder.</p>
    <p><b>Catch an alignment.</b> Planets move one day with every ledger. Claim a star as three or more of its planets line up, and its certificate is marked for good.</p>
    <p class="note">It all runs on ${NETWORK.name}, where money is free and has no value. <button class="log__link" data-act="why">Why Stellar</button></p>
    <p class="note">Music: ${out("https://www.scottbuckley.com.au/library/aphelion/", "Aphelion", "")} and ${out("https://www.scottbuckley.com.au/2025/03/simulacra/", "Simulacra", "")} by Scott Buckley, released under ${out("https://creativecommons.org/licenses/by/4.0/", "CC BY 4.0", "")}. Made smaller for the web, and mixed as you play.</p>
    <div class="log__actions"><a class="contact-button" href="#/organise">Host a star hunt</a><button class="log__link" data-act="joinhunt">Join a hunt</button>${tiltNeedsAsking() ? `<button class="log__link" data-act="tilt">Tilt to look around</button>` : ""}</div>`);
}
function joinModal() {
  openModal("Join a hunt", `<form><label class="f"><span>Hunt number</span><input class="f" name="id" inputmode="numeric" pattern="[0-9]{1,9}" required autocomplete="off"></label>
    <p class="note">It is on the big screen, under the code. Scanning the code with your phone is quicker.</p><div class="log__actions"><button class="contact-button">Join</button></div></form>`);
  modal.querySelector("form")!.addEventListener("submit", (e) => (e.preventDefault(), (location.hash = `#/play/${Number(new FormData(e.target as HTMLFormElement).get("id"))}`)));
}

function jumpModal() {
  openModal("Jump to coordinates", `<form id="jumpForm"><div class="coords">
      <label class="f"><span>X</span><input class="f" name="x" autocomplete="off" required value="${sys?.x ?? 0}"></label>
      <label class="f"><span>Y</span><input class="f" name="y" autocomplete="off" required value="${sys?.y ?? 0}"></label></div>
      <p class="note">From −1,000,000 to 1,000,000 on both axes.</p><p class="form-err" id="jumpErr"></p>
      <div class="log__actions"><button class="contact-button">Engage</button></div></form>`);
  const form = $("jumpForm") as HTMLFormElement; // no number pad: an iPhone's has no minus on it
  const whole = (at: FormDataEntryValue | null) => Number(String(at).replace(/[\u2212\u2013]/g, "-").replace(/[,\s]/g, ""));
  form.addEventListener("paste", (e) => {
    const both = e.clipboardData?.getData("text").replace(/[\u2212\u2013]/g, "-").match(/^\D*?(-?\d+)\s*[,;\s]\s*(-?\d+)\D*$/); // "3009, 3024", as on a certificate
    if (both) e.preventDefault(), form.querySelectorAll("input").forEach((box, i) => (box.value = both[i + 1]));
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const x = whole(f.get("x")), y = whole(f.get("y"));
    if (!Number.isInteger(x) || !Number.isInteger(y) || Math.abs(x) > COORD_MAX || Math.abs(y) > COORD_MAX)
      return void ($("jumpErr").textContent = "Coordinates must be whole numbers between −1,000,000 and 1,000,000.");
    const s = cosmos.systemAt(x, y);
    if (!s) {
      const n = brightestNear(x, y, 8)[0];
      $("jumpErr").innerHTML = `There is no star at ${x}, ${y}. Only empty space.` + (n ? ` <button class="opening__link" id="nearBtn">Nearest bright star: ${n.x}, ${n.y}</button>` : "");
      $("nearBtn")?.addEventListener("click", () => (modal.close(), warpTo(cosmos.systemAt(n!.x, n!.y)!)));
      return;
    }
    modal.close();
    warpTo(s);
  });
}

/** "Find your star": a name always leads to the same star. `shared`: opened from a friend's link. */
function mineModal(typed = "", shared = false) {
  const name = tidyName(typed);
  let s: System | null = null;
  for (let turn = 0; name && !s && turn < 40; turn++) s = goodStop(...cellOf(name, turn));
  openModal("Find your star", `${s ? `<div class="mine"><p><bdi>${esc(name)}</bdi>${shared ? "’s star is" : ", your star is"}</p>
      <p class="mine__star" style="--star:${s.star.color}">${esc(s.name)}</p><p class="note">${esc(s.star.spectral)} ${esc(s.star.kind)} · ${count(s.planets.length, "planet")} · ${s.x}, ${s.y}</p>${zoneMap(s)}</div>
      <div class="log__actions"><button class="contact-button" data-act="warp" data-at="${s.x},${s.y}">Fly there</button><span class="log__links"><button class="log__link" data-act="copymine" data-at="${esc(name)}">Copy a link for a friend</button></span></div>`
    : `<p>There are 640 billion stars out there. Your name leads to one of them.</p>`}
    <form class="mine__form"><label class="f"><span>${shared ? "Now find yours" : s ? "Try another name" : "Your name"}</span><input class="f" name="n" required maxlength="40" autocomplete="off" spellcheck="false"></label><button class="${s ? "log__link" : "contact-button"}">Find my star</button></form>
    <p class="note">The same name always leads to the same star. It belongs to nobody until it is claimed on the chain. Your name is not sent anywhere: it is only in the link, if you copy it.</p>`);
  modal.querySelector<HTMLElement>(s ? "[data-act=warp]" : "input")!.focus();
  if (scene === 0 && s) (target = s), showTarget(); // and the journey goes there
  modal.querySelector("form")!.addEventListener("submit", (e) => (e.preventDefault(), tick(), mineModal(String(new FormData(e.target as HTMLFormElement).get("n")))));
}

// ================= HUD =================
function tickSim() {
  const now = performance.now();
  const dt = now - lastT;
  lastT = now;
  const behind = clock.now() - simH;
  if (speed === 1) simH += Math.abs(behind) > 1000 ? behind : behind * Math.min(1, dt / 400); // follow the chain, no jumps but the first
  else simH += (dt / LEDGER_MS) * speed;
  $("blockNum").textContent = clock.ledger ? fmt(Math.floor(simH)) : "—";
  document.querySelectorAll(".live-block").forEach((e) => (e.textContent = $("blockNum").textContent));
  requestAnimationFrame(tickSim);
}
function updateNet() {
  $("netName").textContent = clock.online ? NETWORK.name : "offline";
  $("netName").classList.toggle("live", clock.online);
  $("blockWrap").hidden = !clock.online; // no "Ledger —" while offline
  $("olChainCell").classList.toggle("off", !clock.online);
  $("olChain").innerHTML = clock.online ? `Ledger <span class="live-block">${$("blockNum").textContent}</span>` : "Offline";
  $("olChainSub").textContent = clock.online ? "one ledger, one planet day" : "Exploring still works";
  if (clock.online && unread && scene === 4 && disco === undefined && !claimState.pending) void refreshDiscovery(1); // the connection is back, and so is the button to claim
}

/** Browsers hold every sound back until the first click or key, unless they know the site. */
const unheard = () => document.body.classList.contains("unheard");
/** Pressing the sound button before anything could be heard means "let me hear it", not "mute". */
const toggleSound = () => (unheard() && !isMuted() ? void readTitle() : setSound(isMuted()));

/** keep: remember it for the next visit, as when the player chose it. */
function setSound(on: boolean, keep = true) {
  setMuted(!on, keep);
  if (!on) hush();
  $("soundBtn").setAttribute("aria-pressed", String(on));
}
function setCC(on: boolean) {
  log.style.visibility = on ? "" : "hidden";
  $("ccBtn").setAttribute("aria-pressed", String(on));
}

// ================= cursor, parallax =================
function bindCursor() {
  if (!matchMedia("(pointer: fine)").matches || reducedMotion) return;
  document.documentElement.classList.add("has-cursor");
  const c = $("cursor");
  c.popover = "manual";
  raiseCursor();
  let x = -100, y = -100, cx = x, cy = y;
  addEventListener("pointermove", (e) => {
    x = e.clientX;
    y = e.clientY;
    c.classList.add("cursor--on");
    c.classList.toggle("cursor--hover", !!(e.target as HTMLElement).closest("a, button, input, label, .plabel"));
    // the log leans with the pointer
    const mx = x / innerWidth - 0.5, my = y / innerHeight - 0.5;
    log.style.setProperty("--par-x", `${mx * 10}px`);
    log.style.setProperty("--par-y", `${my * 8}px`);
  });
  document.addEventListener("pointerleave", () => c.classList.remove("cursor--on"));
  const loop = () => {
    cx += (x - cx) * 0.35;
    cy += (y - cy) * 0.35;
    c.style.transform = `translate(${cx}px, ${cy}px)`;
    requestAnimationFrame(loop);
  };
  loop();
}

// ================= input =================
function onAct(act: string, at?: string, el?: HTMLElement) {
  tick();
  if (act === "claim") return void claim();
  if (act === "relight") return void relight();
  if (act === "joinhunt") return joinModal();
  if (act === "almanac") return void almanacModal();
  if (act === "dedicate") return void dedicateModal(cosmos.systemAt(...(at!.split(",").map(Number) as [number, number]))!);
  if (act === "carry") return void carryModal();
  if (act === "bring") return bringModal();
  if (act === "connect") return void connectWallet().then((chosen) => void (chosen && walletClick()));
  if (act === "keep") return void keeping((m, c) => m.keep(c));
  if (act === "takein") return void keeping((m, c) => m.takeIn(c));
  if (act === "playas" || act === "newguest") {
    if (act === "newguest") letGo(), guest();
    else useWallet(wallet(), at === wallet() ? null : at);
    updateWallet();
    if (scene === 4) rerenderSystem();
    return void walletClick();
  }
  if (act === "walletclaim") return void connectWallet().then((chosen) => void (chosen && claim()));
  if (act === "disconnect") {
    void leave();
    useWallet(null);
    updateWallet();
    if (scene === 4) rerenderSystem();
    return void walletClick();
  }
  if (act === "copykey") return void copyLink(el!, carried(), "Copy this code:", "Copied");
  if (act === "tilt") return void askToTilt(stage).then((yes) => (el!.textContent = yes ? "Tilting is on" : "Your phone said no"));
  if (act === "certificate") return certificateModal(sys!);
  if (act === "savecert") return saveCertificate(at!, el!);
  if (act === "copycert") return copyHash(`cert=${at}`, el!);
  if (act === "mine") return mineModal();
  if (act === "why") return void whyModal();
  if (act === "copymine") return copyHash(`name=${encodeURIComponent(at!)}`, el!);
  if (act === "warp") return modal.close(), warpTo((at && cosmos.systemAt(...(at.split(",").map(Number) as [number, number]))) || randomNear());
  if (act === "jump") return jumpModal();
  if (act === "system") return goTo(4);
  if (act === "planets") return goTo(5);
  if (act === "prove") return proofModal(sys!);
  if (act === "explore") return setExplore(true);
  if (act === "pilot") {
    if (exploring) setExplore(false, false);
    return setPilot(true);
  }
  if (act === "record") return sys && openModal("Star record", dossierHTML(sys));
  if (act === "close") return modal.close();
}

/** What every page has: sound and the way home. */
function bind() {
  // browsers allow sound only after a click or key press (Esc and Shift don't count); later calls do nothing
  for (const t of ["click", "keydown"]) addEventListener(t, () => {
    if (navigator.userActivation?.hasBeenActive === false) return;
    initAudio();
    setTimeout(() => document.body.classList.remove("unheard")); // after this press has been dealt with
  });
  $("soundBtn").onclick = toggleSound;
  $("brand").onclick = (e) => (e.preventDefault(), home());
}
function bindJourney() {
  $("beginBtn").onclick = begin;
  addEventListener("click", () => void readTitle()); // anywhere on the title: sound is allowed from here on
  $("skipBtn").onclick = () => void skip();
  $("ccBtn").onclick = () => setCC($("ccBtn").getAttribute("aria-pressed") !== "true");
  $("walletBtn").onclick = walletClick;
  $("cue").onclick = () => (scene === LAST ? goTo(1) : next());
  $<HTMLAnchorElement>("chainLink").href = about(CONTRACT);
  $("guideLink").onclick = howModal;

  document.body.addEventListener("click", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-act],[data-planet],[data-speed],[data-step],[data-layer]");
    if (!t) return;
    if (scene === 3 && busy) return; // mid-jump: leaving would strand the warp tunnel and its flash (Skip hides for the same reason)
    if (t.dataset.step) return void (t.getAttribute("aria-disabled") !== "true" && goTo(+t.dataset.step, { force: +t.dataset.step !== scene }));
    if (t.dataset.planet) return modal.open && modal.close(), void pickPlanet(+t.dataset.planet); // the star record may be a dialog
    if (t.dataset.layer) {
      const on = t.getAttribute("aria-pressed") !== "true";
      t.setAttribute("aria-pressed", String(on));
      return stage.setLayer(t.dataset.layer as "orbits" | "zone" | "labels", on);
    }
    if (t.dataset.speed) {
      speed = +t.dataset.speed;
      tick();
      document.querySelectorAll("[data-speed]").forEach((o) => o.setAttribute("aria-pressed", String(o === t)));
      return;
    }
    if (t.dataset.act) return void onAct(t.dataset.act, t.dataset.at, t);
  });

  // one wheel gesture, swipe or arrow key = one scene
  // A gesture ends only after 250 ms without wheel events, so trackpad momentum can't fire a second scene.
  let wheelAcc = 0, armed = true, quiet = 0;
  addEventListener("wheel", (e) => {
    if (exploring || piloting || modal.open || scrolls(e.target)) return; // exploring: the wheel zooms
    stage?.nudge(e.deltaY); // every scroll moves the scene, even mid-transition
    if (scene === 0) return;
    clearTimeout(quiet);
    quiet = window.setTimeout(() => { armed = true; wheelAcc = 0; }, 250);
    if (!armed) return;
    if (busy) return void (armed = false); // scrolling during a transition is spent, not queued
    wheelAcc += e.deltaY;
    if (Math.abs(wheelAcc) > 40) {
      wheelAcc > 0 ? next() : prev();
      armed = false;
    }
  }, { passive: true });
  let ty = 0;
  let tl = 0;
  addEventListener("touchstart", (e) => (ty = tl = e.touches[0].clientY), { passive: true });
  addEventListener("touchmove", (e) => {
    if (exploring || piloting || modal.open || e.touches.length > 1) return;
    const y = e.touches[0].clientY;
    stage?.nudge((tl - y) * 2);
    tl = y;
  }, { passive: true });
  addEventListener("touchend", (e) => {
    if (exploring || piloting || modal.open || scene === 0 || scrolls(e.target)) return;
    const dy = ty - e.changedTouches[0].clientY;
    if (Math.abs(dy) > 60) dy > 0 ? next() : prev();
  }, { passive: true });

  addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).matches("input, textarea")) return; // a browser shortcut, or typing
    if (e.key === "m" || e.key === "M") return toggleSound();
    if (modal.open) return;
    if (piloting) return void (e.key === "Escape" && setPilot(false)); // other keys fly the lander
    if (exploring) return void (e.key === "Escape" && setExplore(false)); // other keys fly the camera
    if (scene === 0) {
      if (e.key === "Escape") return void skip();
      if ((e.target as HTMLElement).closest("button:not(#beginBtn), a")) return; // the key presses that one
      if (e.key === "Enter" || e.key === " ") return e.preventDefault(), void (e.repeat || begin());
      return;
    }
    if (scene === 4 && FLY_START.has(e.code)) return e.preventDefault(), void flyFromArrival(e.code);
    if (e.key === "Escape") return void (hush(), scene < 3 ? skip() : scene === 5 ? goTo(4) : undefined);
    if (["ArrowDown", "PageDown", " "].includes(e.key) && !(e.target as HTMLElement).matches("button, a")) return e.preventDefault(), void next();
    if (["ArrowUp", "PageUp"].includes(e.key)) return e.preventDefault(), void prev();
  });

  stage.record = () => (narrow() ? 0 : 348);
  stage.onPick = (i) => (piloting ? undefined : exploring ? visit(i) : pickPlanet(i));
  $("shipHint").onclick = () => flyFromArrival();
  $("pilotExit").onclick = () => setPilot(false);
  stage.onLand = showLanding;
  stage.onShot = (i, n) => shipThen(planetLines(sys!, sys!.planets[i]).slice(n - 1, n)); // the planet speaks each part as it is shown
  stage.onLeave = card;
  stage.onDock = () => card("Docked", `Ring station · ${sys!.name}`);
  $("exploreExit").onclick = () => setExplore(false);
  // the headline comes after the story, and a claim or a late font can lengthen it
  const sizes = new ResizeObserver(() => (fit(), log.hasAttribute("data-typing") || follow($("logData"))));
  for (const id of ["logStory", "logQ", "logBody", "logData"]) sizes.observe($(id));
  addEventListener("resize", () => {
    if (scene !== 4 || !sys || busy || piloting || exploring) return syncPanel();
    narrow() ? hideDossier() : showDossier(sys);
    rerenderSystem(); // the "Star record" link comes and goes with the record
  });
  setInterval(() => {
    const el = document.getElementById("pAngle");
    if (el && focus >= 0 && scene === 5) el.textContent = `${stage.planetDeg(focus).toFixed(1)}° in ledger ${fmt(Math.floor(simH))}`;
  }, 250);
}

// ================= boot =================
/** Back to the title, from anywhere. */
const home = () => (history.replaceState(null, "", location.pathname + location.search), location.reload());

const HUNT = /^#\/(?:(play|organise|run|screen|daily|report|events)(?:\/(\d{1,9}))?|(sky)(?:\/(G[A-Z2-7]{55}))?)\/?$/;
/** A hunt's pages take the stage instead of the journey. */
async function hunt(page: string, id: number | string, scanned = "") {
  document.body.classList.add("hunting", `hunting--${page}`);
  if (page === "play" && store.getItem("yonder.muted") === null) setSound(false, false); // a room full of phones: only the big screen speaks
  const pages = { play: () => import("./play.ts").then((m) => m.play), organise: () => import("./organise.ts").then((m) => m.organise), run: () => import("./organise.ts").then((m) => m.run), screen: () => import("./screen.ts").then((m) => m.screen), daily: () => import("./daily.ts").then((m) => m.daily), sky: () => import("./sky.ts").then((m) => m.sky), report: () => import("./report.ts").then((m) => m.report), events: () => import("./events.ts").then((m) => m.events) };
  const root = $("hunt"), status = $("status"), slow = setTimeout(() => (status.textContent = "Still loading"), PATIENCE);
  status.textContent = page === "daily" ? "Hiding today's star" : page === "sky" || page === "events" ? "Joining the stars" : "Finding the hunt";
  try {
    const [show, c] = await Promise.all([pages[page as keyof typeof pages](), openChain(cosmos)]);
    if (c.rehearsal) document.body.classList.add("rehearsing");
    await show(root, new Helm(stage, c.chain, cosmos), id as never, scanned);
  } catch (e) {
    $("opening").classList.add("opening--ready", "opening--gone");
    root.innerHTML = `<div class="sheet"><p class="err" role="alert">${esc(friendly(e))}</p><div class="row"><button class="contact-button" id="again">Try again</button><button class="log__link" id="leave">Yonder</button></div></div>`;
    $("again").onclick = () => location.reload();
    $("leave").onclick = home;
  } finally {
    clearTimeout(slow);
  }
}

async function boot() {
  // a hunt's pages say so themselves
  keepCurrent(() => $("opening").classList.contains("opening--ready") && !document.body.classList.contains("hunting") && openModal("That didn't open", "<p>Part of Yonder couldn't load. Check your connection and try again.</p>"));
  const brought = location.hash.match(/^#\/carry\/(S[A-Z2-7]{55})$/)?.[1];
  if (brought) history.replaceState(null, "", location.pathname + location.search); // a key has no business in the address bar
  // the computer with their wallet showed this phone a code
  const keeper = location.hash.match(KEEP)?.[1];
  if (keeper) history.replaceState(null, "", location.pathname + location.search);
  // a hunt's page without the hunt's number gives way to the one that leads to it
  const bare = location.hash.match(/^#\/(play|run|screen|report)\/?$/)?.[1];
  if (bare) history.replaceState(null, "", bare === "play" ? location.pathname + location.search : bare === "run" ? "#/organise" : "#/events");
  // someone's code opens the hunt with them waiting in it, and is not left in the address bar: it works once
  const scanned = location.hash.match(MEET);
  if (scanned) history.replaceState(null, "", `#/play/${scanned[1]}`);
  const found = location.hash.match(HUNT), route = found && ([found[0], found[1] ?? found[3], found[2] ?? found[4]] as const);
  if (route) document.body.classList.add("hunting");
  // between the journey and a hunt, or from one hunt to another, start afresh: only links within the journey open in place
  addEventListener("hashchange", () => (route || HUNT.test(location.hash) || /^#\/(carry|meet|keep)\//.test(location.hash) ? location.reload() : linked(true)));
  bindCursor();
  void document.fonts.load("500 16px Jost"); // painted on the cockpit's panels, which can't wait for it
  setSound(!isMuted(), false);
  document.body.classList.toggle("unheard", navigator.userActivation?.hasBeenActive === false);
  $("soundNote").textContent = `${matchMedia("(pointer: coarse)").matches ? "Tap" : "Click"} anywhere for sound`;
  const status = $("status");

  const scenePromise = import("./scene.ts");
  cosmos = await openGalaxy();
  status.textContent = "Tuning to Stellar";
  await Promise.race([clock.start(), sleep(2500)]);
  simH = clock.now();
  clock.onSync(updateNet);
  updateNet();
  status.textContent = "Igniting stars";
  const { Stage } = await scenePromise;
  stage = new Stage($<HTMLCanvasElement>("stage"), cosmos, $("labels"), $("pilots"));
  if (import.meta.env.DEV) (window as any).__stage = stage; // dev-only: lets the browser checks freeze a pose
  stage.height = () => simH;
  const asked = targetFromHash();
  target = asked ?? cosmos.systemAt(...HOME_STAR)!;
  stage.showHorizon(target.star.color);
  bind();
  tilt(stage);
  tickSim();
  // A room full of phones shares one address, and Stellar limits questions by address: there, only the big screen asks.
  if (!route || ["daily", "screen", "sky", "report", "events"].includes(route[1])) pulse(NETWORK, CONTRACT, (b, sec) => {
    stage.meteors.fall(b.transactions, b.claims, sec);
    $("skyNote").hidden = false;
  });
  setInterval(tickAlignment, 500);
  const today = dayAt(now());
  if (route?.[1] === "sky") return hunt("sky", route[2] ?? "");
  if (route) return hunt(route[1], route[1] === "daily" ? Math.min(Number(route[2]) || today, today) : Number(route[2]), scanned?.[2]);

  buildJourney();
  bindJourney();
  showTarget();
  $("dailyLink").textContent = finished(daybook()[today]) ? `Daily Star ${today}, played` : `Play Daily Star ${today}`;
  $("olRoll").onclick = () => (tick(), (target = randomTarget()), showTarget());
  void latestDiscovery();
  if (!asked) freed = freeTarget();
  updateWallet();
  updateJourney();
  $("opening").classList.add("opening--ready");
  $("beginBtn").removeAttribute("data-gone");
  $("beginBtn").focus({ preventScroll: true });
  linked();
  if (brought) bringModal(brought);
  if (keeper) void keeping((m, c) => m.handOver(c, keeper));
  if (bare) joinModal();
  setTimeout(readTitle, 1600); // as the letters settle
}

boot().catch((e) => {
  console.error(e);
  $("status").textContent = "The ship failed to start. Check your connection, then reload.";
  addEventListener("online", () => location.reload());
});
