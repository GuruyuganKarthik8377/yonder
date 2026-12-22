use crate::hash::{Rng, SALT_PLANET};
use crate::math::isqrt;
use crate::star::{Class, Star};
use crate::{Zones, MAX_ORBIT_MAU, MAX_PLANETS, MILLI_DAYS_PER_LEDGER};

/// What a planet is like.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum PlanetType {
    /// Lava world, too close to its star.
    Molten,
    /// Airless rock.
    Barren,
    /// Thick, scorching atmosphere.
    Greenhouse,
    /// Dry world.
    Desert,
    /// Continents and oceans: the rare prize.
    Terran,
    /// One global ocean.
    Ocean,
    /// Ice-covered rock.
    Frozen,
    /// Hydrogen giant.
    GasGiant,
    /// Water and ammonia giant.
    IceGiant,
    /// Small icy body.
    Dwarf,
}

impl PlanetType {
    pub const ALL: [PlanetType; 10] = [
        Self::Molten,
        Self::Barren,
        Self::Greenhouse,
        Self::Desert,
        Self::Terran,
        Self::Ocean,
        Self::Frozen,
        Self::GasGiant,
        Self::IceGiant,
        Self::Dwarf,
    ];

    /// A plain description, such as "terran world".
    pub const fn kind(self) -> &'static str {
        match self {
            Self::Molten => "molten world",
            Self::Barren => "barren world",
            Self::Greenhouse => "greenhouse world",
            Self::Desert => "desert world",
            Self::Terran => "terran world",
            Self::Ocean => "ocean world",
            Self::Frozen => "frozen world",
            Self::GasGiant => "gas giant",
            Self::IceGiant => "ice giant",
            Self::Dwarf => "dwarf planet",
        }
    }

    /// The colour to draw it in, such as "#3b7dd8".
    pub const fn color(self) -> &'static str {
        match self {
            Self::Molten => "#ff6a3d",
            Self::Barren => "#9a9a9a",
            Self::Greenhouse => "#e8c27a",
            Self::Desert => "#d9a066",
            Self::Terran => "#4fa36b",
            Self::Ocean => "#3b7dd8",
            Self::Frozen => "#cfe8f3",
            Self::GasGiant => "#d8b48a",
            Self::IceGiant => "#7fc8d8",
            Self::Dwarf => "#b9b2a8",
        }
    }

    /// Smallest and largest radius, in hundredths of Earth's.
    const fn sizes(self) -> (i64, i64) {
        match self {
            Self::Molten => (30, 150),
            Self::Barren => (20, 160),
            Self::Greenhouse => (80, 150),
            Self::Desert => (50, 180),
            Self::Terran => (80, 160),
            Self::Ocean => (90, 220),
            Self::Frozen => (30, 150),
            Self::GasGiant => (600, 1400),
            Self::IceGiant => (300, 600),
            Self::Dwarf => (10, 40),
        }
    }
}

/// One world orbiting a star.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Planet {
    pub kind: PlanetType,
    /// Orbit radius, in milli-AU.
    pub orbit_mau: i64,
    /// Orbital period, in milli-days (Kepler's third law).
    pub period_mdays: i64,
    /// Angle at ledger 0, in milli-degrees.
    pub phase_mdeg: i64,
    /// Radius, in hundredths of Earth's.
    pub radius_ce: i64,
    pub rings: bool,
    pub moons: i64,
    /// The orbit lies inside the habitable zone.
    pub in_habitable: bool,
}

impl Planet {
    /// Reports whether the planet could host life as we know it.
    pub fn habitable(&self) -> bool {
        self.in_habitable && matches!(self.kind, PlanetType::Terran | PlanetType::Ocean)
    }

    /// Where the planet is on its orbit at a ledger, in milli-degrees. One
    /// in-game day passes per ledger, so inner planets of small stars race
    /// around while outer giants barely move.
    pub fn angle_at(&self, ledger: u32) -> i64 {
        let period = (self.period_mdays / MILLI_DAYS_PER_LEDGER).max(1);
        let progress = i64::from(ledger) % period * 360_000 / period;
        (self.phase_mdeg + progress) % 360_000
    }
}

/// A system's planets, innermost first, kept inline so that nothing allocates.
/// It reads as a slice.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Planets {
    items: [Planet; MAX_PLANETS],
    len: usize,
}

impl Planets {
    /// The letter of planet `i`, as in exoplanet catalogues: 'b', 'c', ...
    pub const fn letter(i: usize) -> char {
        (b'b' + i as u8) as char
    }

    fn push(&mut self, p: Planet) {
        self.items[self.len] = p;
        self.len += 1;
    }
}

impl core::ops::Deref for Planets {
    type Target = [Planet];
    fn deref(&self) -> &[Planet] {
        &self.items[..self.len]
    }
}

/// Fills the unused slots of [`Planets`].
const NO_PLANET: Planet = Planet {
    kind: PlanetType::Dwarf,
    orbit_mau: 0,
    period_mdays: 0,
    phase_mdeg: 0,
    radius_ce: 0,
    rings: false,
    moons: 0,
    in_habitable: false,
};

pub(crate) fn make(x: i64, y: i64, star: &Star, zones: &Zones) -> Planets {
    let mut r = Rng::for_cell(x, y, SALT_PLANET);
    let mut out = Planets {
        items: [NO_PLANET; MAX_PLANETS],
        len: 0,
    };

    // Hot, massive stars blow their discs away; sun-like stars keep the most.
    let (lo, hi) = match star.class {
        Class::O | Class::B => (0, 3),
        Class::A => (0, 5),
        Class::M => (0, 6),
        Class::F | Class::G | Class::K => (1, MAX_PLANETS as i64),
    };
    let n = r.between(lo, hi);

    // First orbit: beyond the dust's edge, about 0.1 AU * sqrt(L).
    let sqrt_l = isqrt(star.lum_ms as u64 * 1000);
    let mut orbit = (sqrt_l / 10 * r.between(100, 300) / 100).max(15);

    // The order of the draws below is part of the universe: keep it.
    for _ in 0..n {
        if orbit > MAX_ORBIT_MAU {
            break;
        }
        let kind = draw_type(&mut r, orbit, zones);
        let (small, large) = kind.sizes();
        let radius_ce = r.between(small, large);
        let phase_mdeg = r.between(0, 359_999);
        let (rings, moons) = match kind {
            PlanetType::GasGiant | PlanetType::IceGiant => (r.percent(40), r.between(2, 24)),
            PlanetType::Terran | PlanetType::Ocean | PlanetType::Desert | PlanetType::Frozen => {
                (r.percent(3), r.between(0, 3))
            }
            _ => (false, r.between(0, 1)),
        };
        out.push(Planet {
            kind,
            orbit_mau: orbit,
            period_mdays: period(orbit, star.mass_ms),
            phase_mdeg,
            radius_ce,
            rings,
            moons,
            in_habitable: (zones.hz_inner_mau..=zones.hz_outer_mau).contains(&orbit),
        });
        // The next orbit is 1.5 to 2.3 times further out.
        orbit = orbit * r.between(1500, 2300) / 1000;
    }
    out
}

/// Kepler's third law: `T = 365.25 days * a^1.5 / sqrt(M)`, in milli-days.
///
/// `sqrt(a / M)` is computed as `isqrt(a * 1e12 / M)`, which keeps every step
/// below 2^64 for `a <= MAX_ORBIT_MAU` and `M >= 80`.
fn period(orbit_mau: i64, mass_ms: i64) -> i64 {
    let a = orbit_mau as u64;
    let s = isqrt(a * 1_000_000_000_000 / mass_ms as u64) as u64;
    (a * s * 36_525 / 100_000_000) as i64
}

/// Decides what forms at a distance from the star, using its zones.
fn draw_type(r: &mut Rng, orbit: i64, z: &Zones) -> PlanetType {
    use PlanetType::*;
    let roll = r.below(100);
    if orbit < z.hz_inner_mau * 6 / 10 {
        match roll {
            0..=54 => Molten,
            _ => Barren,
        }
    } else if orbit < z.hz_inner_mau {
        match roll {
            0..=39 => Greenhouse,
            40..=69 => Desert,
            _ => Barren,
        }
    } else if orbit <= z.hz_outer_mau {
        match roll {
            0..=19 => Terran,
            20..=37 => Ocean,
            38..=69 => Desert,
            _ => Barren,
        }
    } else if orbit < z.frost_mau {
        match roll {
            0..=44 => Frozen,
            45..=74 => Barren,
            _ => Desert,
        }
    } else {
        match roll {
            0..=44 => GasGiant,
            45..=74 => IceGiant,
            _ => Dwarf,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn real_orbits_take_real_years() {
        assert_eq!(period(1000, 1000), 365_250); // Earth
        assert!((4_320_000..4_345_000).contains(&period(5200, 1000))); // Jupiter: about 4332 days
    }

    #[test]
    fn extreme_orbits_do_not_overflow() {
        let mut last = 0;
        for a in [15, 1000, 100_000, MAX_ORBIT_MAU] {
            let p = period(a, 80);
            assert!(p > last, "period({a}, 80) = {p}");
            last = p;
        }
        assert!(period(15, 60_000) > 0);
    }

    #[test]
    fn planets_go_round() {
        let p = Planet {
            period_mdays: 10_000,
            phase_mdeg: 90_000,
            ..NO_PLANET
        };
        for (ledger, want) in [(0, 90_000), (1, 126_000), (5, 270_000), (10, 90_000)] {
            assert_eq!(p.angle_at(ledger), want);
        }
        let fast = Planet {
            period_mdays: 10, // shorter than a ledger
            ..NO_PLANET
        };
        assert!((0..360_000).contains(&fast.angle_at(u32::MAX)));
    }
}
