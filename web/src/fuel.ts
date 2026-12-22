// The lander's tank, 0 empty to 1 full. The first jump uses most of it; one full refuel at a ring station and fuel is no limit after that.
export const tank = { endless: false }; // for this visit, at every star; a reload starts the journey, and the refuel, again
export const AFTER_JUMP = 0.45; // enough to cruise to the station with some to spare
export const LOW = 0.15;
export const RESERVE = 0.35; // engine power left on an empty tank: slow, never stranded

const LASTS = 300; // seconds of full ordinary thrust in a full tank
const FILLS = 14; // seconds at the station from empty to full

/** main, side: how hard the main engine and the sideways and lift jets push, 1 = full without boost. */
export const burnFuel = (fuel: number, main: number, side: number, boost: boolean, dt: number) =>
  Math.max(0, fuel - (dt * (main * (boost ? 2.2 : 1) + side * 0.5)) / LASTS);
export const refuel = (fuel: number, dt: number) => Math.min(1, fuel + dt / FILLS);
