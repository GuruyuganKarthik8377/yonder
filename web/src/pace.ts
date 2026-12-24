/** Seconds of slow frames before it leaves full sharpness. Loading a scene stutters for up to a second, even on a fast phone. */
const PATIENT = 1.6;

/** Picks how sharply to draw (0 = full, each step softer) from how long frames take. Feed it every frame's seconds. */
export function pacer(steps: number) {
  let at = 0, avg = 1 / 60, slow = 0, good = 0, wait = 6, full = 0, hold = 0;
  return (dt: number) => {
    if (dt <= 0 || dt > 0.25) return at; // a hidden tab or a loading hitch says nothing about drawing
    avg += (Math.min(dt, avg * 2) - avg) * 0.1; // one long frame is a hitch, and only many are a slow device
    slow = avg > 1 / 48 ? slow + dt : 0;
    good = avg < 1 / 55 ? good + dt : 0;
    hold -= dt;
    if (slow > 0.7 && at === steps - 1 && avg > full * 0.9) {
      // softer drawing won nothing, so something else sets the pace (a power saver's 30 frames, say): back to sharp, and leave it a while
      at = slow = 0;
      hold = 60;
    } else if (slow > (at ? 0.7 : PATIENT) && at < steps - 1 && hold <= 0) {
      if (at === 0) full = avg;
      (at++, (slow = good = 0), (wait = Math.min(wait * 1.6, 60))); // each drop makes it slower to try again, so it can't flicker
    } else if (good > wait && at > 0) (at--, (good = 0));
    return at;
  };
}
