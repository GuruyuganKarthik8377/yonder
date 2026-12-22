use crate::hash::{Rng, SALT_STAR};
use crate::math::{isqrt, lerp};

/// A star's spectral class, from hottest (O) to coolest (M).
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
#[repr(u8)]
pub enum Class {
    O,
    B,
    A,
    F,
    G,
    K,
    M,
}

/// The real ranges of one spectral class. "Hot" is subclass 0, "cool" is 9.
struct ClassInfo {
    class: Class,
    letter: char,
    /// How common, per million stars.
    weight: u64,
    temp_hot: i64,
    temp_cool: i64,
    mass_hot: i64,
    mass_cool: i64,
    kind: &'static str,
    color: &'static str,
}

/// Frequencies follow observed stars (about 3 in 4 are red dwarfs), except that
/// O stars are raised from about 1 in 3 million to 1 in 100,000 so that
/// explorers can find one.
#[rustfmt::skip]
const CLASSES: [ClassInfo; 7] = [
    info(Class::O, 'O', 10, (41_000, 31_000), (60_000, 16_000), "blue giant", "#9bb0ff"),
    info(Class::B, 'B', 1_300, (30_000, 10_500), (16_000, 2_100), "blue-white star", "#aabfff"),
    info(Class::A, 'A', 6_000, (10_000, 7_600), (2_100, 1_400), "white star", "#cad7ff"),
    info(Class::F, 'F', 30_000, (7_500, 6_100), (1_400, 1_040), "yellow-white star", "#f8f7ff"),
    info(Class::G, 'G', 76_000, (6_000, 5_300), (1_040, 800), "yellow dwarf", "#fff4ea"),
    info(Class::K, 'K', 121_000, (5_200, 3_900), (800, 450), "orange dwarf", "#ffd2a1"),
    info(Class::M, 'M', 765_690, (3_800, 2_400), (450, 80), "red dwarf", "#ffb07a"),
];

const fn info(
    class: Class,
    letter: char,
    weight: u64,
    temp: (i64, i64),
    mass: (i64, i64),
    kind: &'static str,
    color: &'static str,
) -> ClassInfo {
    ClassInfo {
        class,
        letter,
        weight,
        temp_hot: temp.0,
        temp_cool: temp.1,
        mass_hot: mass.0,
        mass_cool: mass.1,
        kind,
        color,
    }
}

impl Class {
    pub const ALL: [Class; 7] = [
        Self::O,
        Self::B,
        Self::A,
        Self::F,
        Self::G,
        Self::K,
        Self::M,
    ];

    /// The class letter, as in "G".
    pub const fn letter(self) -> char {
        CLASSES[self as usize].letter
    }

    /// A plain description, such as "yellow dwarf".
    pub const fn kind(self) -> &'static str {
        CLASSES[self as usize].kind
    }

    /// How special such a star is, from its real share of the galaxy: about 1
    /// star in 100,000 is Legendary, 1 in 770 Epic, 1 in 170 Rare and 1 in 9
    /// Uncommon.
    pub const fn rarity(self) -> &'static str {
        match self {
            Class::O => "Legendary",
            Class::B => "Epic",
            Class::A => "Rare",
            Class::F | Class::G => "Uncommon",
            Class::K | Class::M => "Common",
        }
    }

    /// The colour to draw it in, such as "#fff4ea".
    pub const fn color(self) -> &'static str {
        CLASSES[self as usize].color
    }

    /// Draws a class by weight. It must be the first draw from the star's
    /// stream, so that [`class_at`] and [`make`] always agree.
    fn draw(r: &mut Rng) -> Self {
        let mut roll = r.below(1_000_000);
        for info in &CLASSES {
            if roll < info.weight {
                return info.class;
            }
            roll -= info.weight;
        }
        Class::M
    }
}

/// The sun of a system.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Star {
    pub class: Class,
    /// 0 (hottest) to 9 (coolest), as in "G2".
    pub subclass: i64,
    /// Surface temperature.
    pub temp_k: i64,
    /// Mass, in milli-suns.
    pub mass_ms: i64,
    /// Luminosity, in milli-suns.
    pub lum_ms: i64,
    /// Radius, in thousandths of the Sun's.
    pub radius_ms: i64,
}

pub(crate) fn make(x: i64, y: i64) -> Star {
    let mut r = Rng::for_cell(x, y, SALT_STAR);
    let class = Class::draw(&mut r);
    let info = &CLASSES[class as usize];
    let subclass = r.between(0, 9);
    let temp_k = lerp(info.temp_hot, info.temp_cool, subclass);
    let mass_ms = lerp(info.mass_hot, info.mass_cool, subclass);
    let lum_ms = luminosity(mass_ms);
    Star {
        class,
        subclass,
        temp_k,
        mass_ms,
        lum_ms,
        radius_ms: radius(lum_ms, temp_k),
    }
}

/// Only the class of the star at `(x, y)`: far cheaper than a whole system.
pub fn class_at(x: i64, y: i64) -> Option<Class> {
    crate::exists(x, y).then(|| Class::draw(&mut Rng::for_cell(x, y, SALT_STAR)))
}

/// The main-sequence mass-luminosity relation, in milli-suns:
///
/// ```text
/// M < 0.43:   L = 0.23 M^2.25   (2.25 is close to the observed 2.3)
/// 0.43 .. 2:  L = M^4
/// 2 .. 55:    L = 1.4 M^3.5
/// > 55:       L = 32000 M
/// ```
fn luminosity(mass_ms: i64) -> i64 {
    let m = mass_ms as u64;
    let l = match mass_ms {
        ..=429 => {
            let q = isqrt(isqrt(m * 1_000_000_000) as u64) as u64; // 1000 * (m / 1000)^0.25
            230 * m * m * q / 1_000_000_000
        }
        430..=1999 => m * m * m * m / 1_000_000_000,
        2000..=54_999 => {
            let s = isqrt(m * 1000) as u64; // 1000 * sqrt(M), with M in suns
            (m * m * m / 1_000_000) * 1400 * s / 1_000_000
        }
        _ => 32_000 * m,
    };
    l.max(1) as i64
}

/// Stefan-Boltzmann: `R = sqrt(L) * (5778 / T)^2`.
fn radius(lum_ms: i64, temp_k: i64) -> i64 {
    isqrt(lum_ms as u64 * 1000) * 5778 * 5778 / (temp_k * temp_k)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_table_is_in_class_order_and_covers_every_star() {
        for (i, info) in CLASSES.iter().enumerate() {
            assert_eq!(info.class as usize, i);
        }
        assert_eq!(CLASSES.iter().map(|c| c.weight).sum::<u64>(), 1_000_000);
    }

    #[test]
    fn the_sun_comes_out_as_the_sun() {
        assert_eq!(luminosity(1000), 1000);
        assert_eq!(radius(1000, 5778), 1000);
    }

    #[test]
    fn luminosity_pieces_meet_where_they_join() {
        for join in [2000, 55_000] {
            let (a, b) = (luminosity(join - 1), luminosity(join));
            assert!(
                a * 100 > b * 95 && a * 100 < b * 105,
                "{a} -> {b} at {join}"
            );
        }
        // A 2.1-sun A0 star shines about 19 times brighter than the Sun.
        assert!((18_000..20_000).contains(&luminosity(2100)));
    }
}
