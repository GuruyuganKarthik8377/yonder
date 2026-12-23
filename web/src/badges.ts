// Pilot badges: small achievements for flying the lander, with a short title sequence when one is earned.
// Kept in this browser only (localStorage). They are not discoveries and never go on chain.
import { beaconSound } from "./audio.ts";
import { wait } from "./ui.ts";

/** Title, what earned it, how to earn it, and its emblem: line art in a 64-unit square. */
export const BADGES = {
  touchdown: ["First touchdown", "You set the lander down on a planet.", "Land on a planet",
    "M10 47Q32 39 54 47M26 19h12l5 10-5 5H26l-5-5zM24 34l-6 8M40 34l6 8M32 34v5M28 24h8"],
  feather: ["Feather landing", "Touched down slower than 5 m/s.", "Touch down slower than 5 m/s",
    "M17 49L43 21M22 43C18 29 28 15 47 15C49 33 37 44 22 43M29 36L28 25M35 30L35 20M29 36L39 37M35 30L45 29"],
  dock: ["First docking", "Latched onto the ring station.", "Dock at the ring station",
    "M32 14a18 18 0 1 0 .01 0M32 19a13 13 0 1 0 .01 0M32 28a4 4 0 1 0 .01 0M32 28v-9M32 36v9M28 32h-9M36 32h9"],
  tour: ["Grand tour", "Landed on every planet around one star.", "Land on every planet around one star",
    "M32 28a4 4 0 1 0 .01 0M10 32a22 13 0 1 0 44 0a22 13 0 1 0-44 0M19 32a13 7 0 1 0 26 0a13 7 0 1 0-26 0M17 20a2.6 2.6 0 1 0 .01 0M42 35a2 2 0 1 0 .01 0M40 41a3.2 3.2 0 1 0 .01 0"],
} as const;
export type BadgeId = keyof typeof BADGES;

const KEY = "yonder.badges", LANDED = "yonder.landed";
function read(key: string): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "[]");
    return new Set(Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
  } catch {
    return new Set(); // unreadable storage: start fresh rather than break the flight
  }
}
function write(key: string, set: Set<string>) {
  try {
    localStorage.setItem(key, JSON.stringify([...set]));
  } catch {
    /* storage full or blocked (private mode): the badge still shows, it just won't be remembered */
  }
}

/** Award a badge once; celebrates the first time only. */
export function award(id: BadgeId) {
  const got = read(KEY);
  if (got.has(id)) return;
  got.add(id);
  write(KEY, got);
  showing = showing.then(() => celebrate(id, got)); // two at one landing take turns
}

/** Remember a landing on planet `name`; true once every planet in `all` has been landed on. */
export function landedOn(name: string, all: string[]): boolean {
  const s = read(LANDED);
  s.add(name);
  write(LANDED, s);
  return all.length > 0 && all.every((n) => s.has(n));
}

const ALL = Object.keys(BADGES) as BadgeId[];
const emblem = (id: BadgeId) =>
  `<svg class="medal" viewBox="0 0 64 64" aria-hidden="true"><circle class="medal__ticks" cx="32" cy="32" r="30.5"/><circle class="medal__ring" cx="32" cy="32" r="27.5" pathLength="1"/><path class="medal__art" d="${BADGES[id][3]}" pathLength="1"/></svg>`;

/** Every badge, lit if earned, for the account dialog. */
export function cabinet(): string {
  const got = read(KEY);
  return `<ul class="medals">${ALL.map((id) => `<li class="${got.has(id) ? "" : "medals--dark"}">${emblem(id)}<b>${BADGES[id][0]}</b><span>${got.has(id) ? "Earned" : BADGES[id][2]}</span></li>`).join("")}</ul>`;
}

/** The film of a landing or a docking has its own titles, so wait for them to clear. */
async function quiet(id: BadgeId) {
  await wait(id === "dock" ? 5000 : 1200); // the docking's title comes a few seconds after the latches
  for (let calm = 0, tries = 0; calm < 4 && tries < 100; tries++) {
    const filming = document.querySelector('.card:not(:empty), .pilot-hud:is([data-shot="0"], [data-shot="1"], [data-shot="2"], [data-shot="3"])');
    calm = filming || document.hidden ? 0 : calm + 1;
    await wait(300);
  }
}

let showing = Promise.resolve();
async function celebrate(id: BadgeId, got: Set<string>) {
  await quiet(id);
  const [title, text] = BADGES[id], mid = (title.length - 1) / 2;
  let live = document.getElementById("badge");
  if (!live) {
    live = Object.assign(document.createElement("div"), { id: "badge" });
    live.setAttribute("role", "status");
    document.body.append(live);
  }
  live.innerHTML = `<div class="badge">
    <i class="badge__flare"></i>${emblem(id)}
    <p class="badge__over">Mission badge</p>
    <p class="badge__title" aria-label="${title}">${[...title].map((c, i) => `<i aria-hidden="true" style="--i:${i - mid}">${c === " " ? "&nbsp;" : c}</i>`).join("")}</p>
    <p class="badge__text">${text}</p>
    <p class="badge__count" aria-label="${got.size} of ${ALL.length} earned">${ALL.map((b) => `<i class="${got.has(b) ? "on" : ""} ${b === id ? "new" : ""}"></i>`).join("")}</p>
  </div>`;
  beaconSound();
  await wait(5600);
  live.firstElementChild?.classList.add("badge--out");
  await wait(900);
  live.textContent = "";
}
