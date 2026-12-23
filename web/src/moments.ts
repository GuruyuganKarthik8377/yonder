// The moments worth stopping for: something of yours being written to Stellar.
import { beaconSound, chargeSound } from "./audio.ts";
import { buzz } from "./device.ts";
import type { Stage } from "./scene.ts";
import { sleep } from "./show.ts";

const WON = [40, 60, 40, 60, 240];

interface Words {
  big: string;
  small: string;
}

/** Charges the star's beacon while Stellar works, and fires it only when the
 *  work is done. A refusal lets it go out. `won`: words for a win. */
export async function ignite<T>(stage: Stage, work: () => Promise<T>, won?: (result: T) => Words): Promise<T> {
  const star = stage.sys, here = () => stage.sys === star && stage.mode === "system"; // the player may have flown on
  const hum = chargeSound();
  stage.beacon.charge();
  try {
    const result = await work();
    if (here()) stage.beacon.fire(won?.(result)), beaconSound();
    won ? buzz(...WON) : buzz(80);
    return result;
  } catch (e) {
    if (here()) stage.beacon.quench();
    throw e;
  } finally {
    hum();
  }
}

/** Listens for a hidden star: the beacon rises, then answers or falls silent. */
export async function listen(stage: Stage, sec: number, found: Words | null) {
  const hum = chargeSound();
  stage.beacon.charge();
  await sleep(sec * 1000);
  hum();
  if (found) stage.beacon.fire(found), beaconSound(), buzz(...WON);
  else stage.beacon.quench(), buzz(25);
}
