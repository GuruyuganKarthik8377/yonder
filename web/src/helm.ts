// What a hunt's pages steer: one stage, showing either the hunt's stars from
// afar or one star system up close.
import type { Galaxy, System } from "yonder-kit/galaxy";
import { warpSound } from "./audio.ts";
import type { Chain } from "./chain.ts";
import type { Patch } from "./live.ts";
import { captainsLog } from "./narration.ts";
import type { Stage } from "./scene.ts";
import type { Sea } from "./sea.ts";
import { $, card, reducedMotion, sleep, wash } from "./show.ts";
import { hush, shipThen } from "./voice.ts";

export class Helm {
  readonly stage: Stage;
  readonly chain: Chain;
  readonly galaxy: Galaxy;
  sea!: Sea;
  /** The system on screen; null over the sea of stars. */
  at: System | null = null;
  #trip = 0;

  constructor(stage: Stage, chain: Chain, galaxy: Galaxy) {
    this.stage = stage;
    this.chain = chain;
    this.galaxy = galaxy;
  }

  /** Lays out a hunt's stars, ready for map(). */
  chart(patch: Patch) {
    this.sea = this.stage.openSea($("tags"), patch);
  }

  /** The title is over: whatever comes next takes the screen. */
  leaveTitle() {
    $("opening").classList.add("opening--ready", "opening--gone");
  }

  /** Jumps to a star. `loud`: with its name across the screen, and the star's own voice.
   *  `there` is called under the flash, as the new star takes the old one's place. */
  async hop(s: System, loud = true, there?: () => void) {
    const trip = ++this.#trip, far = !this.at;
    hush();
    card("", "");
    if (!reducedMotion) warpSound(far ? 0.9 : 0.5);
    if (far) void this.sea?.plunge(s, 0.9);
    await sleep(far && !reducedMotion ? 550 : 0);
    if (trip !== this.#trip) return;
    await wash("#fff", 1, 350);
    if (trip !== this.#trip) return;
    this.at = s;
    this.stage.showSystem(s, true);
    there?.();
    void wash("", 0, 900);
    if (loud) card(s.name, `${s.star.spectral} ${s.star.kind}`), shipThen(captainsLog(s).slice(0, 2));
    await Promise.race([this.stage.arrive(2.8), sleep(900)]);
  }

  /** Shows a star quietly, behind a page. */
  async look(s: System) {
    const trip = ++this.#trip;
    await wash("#000", 1, this.at ? 200 : 500);
    if (trip !== this.#trip) return;
    this.at = s;
    this.stage.showSystem(s, true);
    void wash("", 0, 700);
    void this.stage.arrive(2.8);
  }

  /** Back to the stars. */
  async map() {
    const trip = ++this.#trip;
    hush();
    card("", "");
    if (!this.at && this.stage.mode === "sea") return;
    await wash("#000", 1, 350);
    if (trip !== this.#trip) return;
    this.at = null;
    this.stage.showSea();
    void wash("", 0, 900);
  }
}
