/** Slip below this speed is measured as if the car went this fast, in m/s. Keeps a standing car calm. */
const CREEP = 3;
/** Slip between tread and road at which a tyre pushes hardest along its direction, as share of the speed. */
const PEAK_SLIP = 0.11;
/** Tyres carry extra load less well: share of grip lost when the load doubles. */
const LOAD_LOSS = 0.12;

/** What an axle does at one moment. Speeds in m/s, forces in newtons, seen from its wheels. */
export interface Contact {
  /** Slip in units of the slip with the highest force, along and across. */
  along: number;
  across: number;
  /** Both together; beyond 1 the tyre slides. */
  slip: number;
  pull: number;
  hold: number;
  /** Highest possible change of pull for each m/s of tread speed. */
  stiffness: number;
}

/**
 * Share of the highest force at a given slip: the magic formula with C = 2, B = 1 and E = 0, which rises to 1 at slip 1.
 * Beyond that it falls towards what a sliding tyre still holds.
 */
export function tyreForce(slip: number, sliding: number): number {
  const curve = (2 * slip) / (1 + slip * slip);
  return slip <= 1 ? curve : sliding + (1 - sliding) * curve;
}

/** The slip that gives a share of the highest force without sliding. */
export function slipFor(share: number): number {
  return share < 1e-3 ? share / 2 : (1 - Math.sqrt(1 - Math.min(share, 1) ** 2)) / share;
}

/** Forces of an axle whose treads move at `tread` while the axle moves at `along` and `across`. */
export function touch(
  tread: number, along: number, across: number, load: number, usualLoad: number,
  grip: { along: number; across: number; braking: number; sliding: number; peakAngle: number },
): Contact {
  const reference = Math.max(Math.abs(along), CREEP);
  const slipAlong = (tread - along) / (reference * PEAK_SLIP);
  const slipAcross = -across / (reference * Math.tan(grip.peakAngle));
  const slip = Math.hypot(slipAlong, slipAcross);
  const carried = load * (1 - LOAD_LOSS * (load / usualLoad - 1));
  const share = slip < 1e-6 ? 2 : tyreForce(slip, grip.sliding) / slip;
  // Each direction has a grip of its own, because data sheets tell how a car pulls away and stops, not how it turns.
  const forward = tread > along === along >= 0 ? grip.along : grip.braking;
  return {
    along: slipAlong,
    across: slipAcross,
    slip,
    pull: forward * carried * share * slipAlong,
    hold: grip.across * carried * share * slipAcross,
    stiffness: (2 * forward * carried) / (reference * PEAK_SLIP),
  };
}
