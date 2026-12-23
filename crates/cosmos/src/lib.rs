//! The Yonder universe.
//!
//! Every star system is a pure function of its coordinates: nothing is stored,
//! nothing is random, and every machine computes exactly the same result. All
//! maths is integer (fixed point), and nothing here allocates, so the crate runs
//! unchanged inside a Soroban contract, in a browser and in tests.
//!
//! It is a port of the Gno package `cosmos` from the first version of Yonder and
//! builds the very same universe; `tests/golden.rs` holds the proof.
//!
//! Units:
//! - distances in milli-AU: 1000 = the Earth-Sun distance
//! - masses and luminosities in milli-suns: 1000 = our Sun
//! - temperatures in kelvin
//! - orbital periods in milli-days; one in-game day passes per ledger
//! - angles in milli-degrees (0..=359_999)
#![no_std]
#![forbid(unsafe_code)]

mod hash;
mod math;
mod name;
mod planet;
mod star;

pub use hash::noise;
pub use math::isqrt;
pub use name::Name;
pub use planet::{Planet, PlanetType, Planets};
pub use star::{class_at, Class, Star};

/// Valid coordinates run from `-MAX_COORD` to `MAX_COORD` on both axes: about
/// 4 trillion cells.
pub const MAX_COORD: i64 = 1_000_000;
/// The width and height of a sector, in cells.
pub const SECTOR_SIZE: i64 = 16;
/// How many cells in 1000 hold a star system.
pub const SYSTEM_PER_MILLE: u64 = 160;
/// The most planets a system can have.
pub const MAX_PLANETS: usize = 8;
/// Orbits stop at 1000 AU.
pub const MAX_ORBIT_MAU: i64 = 1_000_000;
/// How much in-game time passes per ledger: one day.
pub const MILLI_DAYS_PER_LEDGER: i64 = 1000;

/// Planets this close together, as seen from their star, are in line. In
/// milli-degrees.
pub const ALIGNED_WITHIN: i64 = 5_000;
/// The fewest planets that make an alignment.
pub const ALIGNED_MIN: usize = 3;
/// How many ledgers an alignment counts for, starting with its own: about a
/// minute, so that a claim sent during one is still in time when it lands.
pub const ALIGNED_FOR: u32 = 12;

/// The zones around a star, in milli-AU.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Zones {
    /// The habitable zone starts here: closer in is too hot.
    pub hz_inner_mau: i64,
    /// The habitable zone ends here: further out is too cold.
    pub hz_outer_mau: i64,
    /// Beyond the frost line ices survive and giants form.
    pub frost_mau: i64,
}

impl Zones {
    fn of(star: &Star) -> Self {
        let lum = star.lum_ms as u64;
        Zones {
            hz_inner_mau: isqrt(lum * 1_000_000 / 1100), // sqrt(L / 1.1) AU
            hz_outer_mau: isqrt(lum * 1_000_000 / 530),  // sqrt(L / 0.53) AU
            frost_mau: isqrt(lum * 1000) * 27 / 10,      // 2.7 * sqrt(L) AU
        }
    }
}

/// Everything that exists at one coordinate.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct System {
    pub x: i64,
    pub y: i64,
    pub name: Name,
    pub star: Star,
    pub zones: Zones,
    pub planets: Planets,
}

impl System {
    /// Reports whether a comet is falling towards the star. Decoration: about 3
    /// systems in 10 have one.
    pub fn has_comet(&self) -> bool {
        noise(self.x, self.y, 720) % 10 < 3
    }

    /// How many planets are in line at a ledger: the most that share one side of
    /// the star, within [`ALIGNED_WITHIN`]. 0 if that is fewer than
    /// [`ALIGNED_MIN`].
    pub fn in_line(&self, ledger: u32) -> usize {
        self.line(ledger).map_or(0, |line| line.0)
    }

    /// The planets in line at a ledger, if there are enough: how many, and the
    /// direction they stand in, in millidegrees.
    pub fn line(&self, ledger: u32) -> Option<(usize, i64)> {
        if self.planets.len() < ALIGNED_MIN {
            return None;
        }
        let mut angles = [0; MAX_PLANETS];
        for (angle, p) in angles.iter_mut().zip(self.planets.iter()) {
            *angle = p.angle_at(ledger);
        }
        let angles = &angles[..self.planets.len()];
        let after = |first: i64| {
            let from = angles.iter().map(move |a| (*a - first).rem_euclid(360_000));
            from.filter(|turn| *turn <= ALIGNED_WITHIN)
        };
        let first = *angles.iter().max_by_key(|a| after(**a).count())?;
        let (most, spread) = (after(first).count(), after(first).max()?);
        (most >= ALIGNED_MIN).then_some((most, (first + spread / 2) % 360_000))
    }

    /// The alignment that a claim made at `ledger` was in time for: the most
    /// planets in line during the last [`ALIGNED_FOR`] ledgers, or 0.
    pub fn alignment(&self, ledger: u32) -> usize {
        self.in_line(self.moment(ledger))
    }

    /// The ledger to remember a claim by: when the most planets stood in line
    /// during the last [`ALIGNED_FOR`], or the claim's own if they did not.
    pub fn moment(&self, ledger: u32) -> u32 {
        (ledger.saturating_sub(ALIGNED_FOR - 1)..=ledger)
            .max_by_key(|l| (self.in_line(*l), *l))
            .unwrap_or(ledger)
    }

    /// The orbit of the asteroid belt, in milli-AU, for systems that have one:
    /// it fills the widest gap between two planets.
    pub fn belt_mau(&self) -> Option<i64> {
        if noise(self.x, self.y, 710) % 10 >= 4 {
            return None;
        }
        let (mut widest, mut orbit) = (179, None);
        for gap in self.planets.windows(2) {
            let (near, far) = (gap[0].orbit_mau, gap[1].orbit_mau);
            let ratio = far * 100 / near;
            if ratio > widest {
                widest = ratio;
                orbit = Some(isqrt((near * far) as u64));
            }
        }
        orbit
    }
}

/// Reports whether `(x, y)` lies inside the galaxy.
pub const fn valid(x: i64, y: i64) -> bool {
    x >= -MAX_COORD && x <= MAX_COORD && y >= -MAX_COORD && y <= MAX_COORD
}

/// Reports whether a star system sits at `(x, y)`.
pub const fn exists(x: i64, y: i64) -> bool {
    valid(x, y) && hash::cell_hash(x, y, hash::SALT_EXISTS) % 1000 < SYSTEM_PER_MILLE
}

/// The star system at `(x, y)`, or `None` if the cell is empty or outside the
/// galaxy.
pub fn system_at(x: i64, y: i64) -> Option<System> {
    if !exists(x, y) {
        return None;
    }
    let star = star::make(x, y);
    let zones = Zones::of(&star);
    Some(System {
        x,
        y,
        name: name::make(x, y),
        planets: planet::make(x, y, &star, &zones),
        star,
        zones,
    })
}

/// The sector that contains cell `(x, y)`.
pub const fn sector_of(x: i64, y: i64) -> (i64, i64) {
    (x.div_euclid(SECTOR_SIZE), y.div_euclid(SECTOR_SIZE))
}

/// The distance between two cells of the galaxy, in cells, rounded down.
pub fn distance(x1: i64, y1: i64, x2: i64, y2: i64) -> i64 {
    let (dx, dy) = (x2 - x1, y2 - y1);
    isqrt((dx * dx + dy * dy) as u64)
}
