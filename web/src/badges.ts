// Pilot badges: small achievements for flying the lander, with a toast when one is earned.
// Kept in this browser only (localStorage). They are not discoveries and never go on chain.
import { beaconSound } from "./audio.ts";

export const BADGES = {
  touchdown: ["First touchdown", "You set the lander down on a planet."],
  feather: ["Feather landing", "Touched down slower than 5 m/s."],
  dock: ["Docked", "Latched onto the ring station."],
  tour: ["Grand tour", "Landed on every planet around one star."],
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

/** Award a badge once; shows the toast the first time only. */
export function award(id: BadgeId) {
  const got = read(KEY);
  if (got.has(id)) return;
  got.add(id);
  write(KEY, got);
  toast(BADGES[id][0], BADGES[id][1], `${got.size} of ${Object.keys(BADGES).length}`);
}

/** Remember a landing on planet `name`; true once every planet in `all` has been landed on. */
export function landedOn(name: string, all: string[]): boolean {
  const s = read(LANDED);
  s.add(name);
  write(LANDED, s);
  return all.length > 0 && all.every((n) => s.has(n));
}

function toast(title: string, text: string, count: string) {
  let box = document.getElementById("badgeToasts");
  if (!box) {
    box = Object.assign(document.createElement("div"), { id: "badgeToasts", className: "badge-toasts" });
    box.setAttribute("role", "status");
    box.setAttribute("aria-live", "polite");
    document.body.append(box);
  }
  const el = document.createElement("div");
  el.className = "badge-toast";
  for (const [cls, t] of [["k", `Badge earned · ${count}`], ["t", title], ["d", text]]) {
    const p = document.createElement("p");
    p.className = `badge-toast__${cls}`;
    p.textContent = t;
    el.append(p);
  }
  box.append(el);
  beaconSound();
  setTimeout(() => el.classList.add("badge-toast--out"), 4200);
  setTimeout(() => el.remove(), 4800);
}
