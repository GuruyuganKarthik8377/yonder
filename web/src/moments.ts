// The moments worth stopping for: something of yours being written to Stellar.
import { beaconSound, chargeSound } from "./audio.ts";
import type { Stage } from "./scene.ts";

/** Charges the star's beacon while Stellar works, and fires it only when the
 *  work is done. A refusal lets it go out. `won`: words for a win. */
export async function ignite<T>(stage: Stage, work: () => Promise<T>, won?: (result: T) => { big: string; small: string }): Promise<T> {
  const star = stage.sys, here = () => stage.sys === star && stage.mode === "system"; // the player may have flown on
  const hum = chargeSound();
  stage.beacon.charge();
  try {
    const result = await work();
    if (here()) stage.beacon.fire(won?.(result)), beaconSound();
    return result;
  } catch (e) {
    if (here()) stage.beacon.quench();
    throw e;
  } finally {
    hum();
  }
}
