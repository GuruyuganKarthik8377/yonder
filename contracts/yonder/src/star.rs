use cosmos::Class;
use soroban_sdk::{contractevent, contracttype, Address, Env, String, Vec};

use crate::certificate;
use crate::error::Error;
use crate::store::{self, Key};

/// A star system, worked out on the spot. Distances are in thousandths of the
/// Earth-Sun distance; mass, light and radius in thousandths of the Sun's.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct StarInfo {
    pub x: i32,
    pub y: i32,
    pub name: String,
    /// The class letter, "O" (hottest) to "M" (coolest).
    pub class: String,
    /// 0 (hottest) to 9, as in "G2".
    pub subclass: u32,
    /// Such as "yellow dwarf".
    pub kind: String,
    /// "Common" to "Legendary".
    pub rarity: String,
    pub temp_k: i64,
    pub mass: i64,
    pub light: i64,
    pub radius: i64,
    pub habitable_from: i64,
    pub habitable_to: i64,
    pub frost_line: i64,
    pub planets: Vec<PlanetInfo>,
    /// What claiming it is worth.
    pub points: u32,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PlanetInfo {
    /// Such as "terran world".
    pub kind: String,
    pub orbit: i64,
    /// Thousandths of a day.
    pub period: i64,
    /// Where it was at ledger 0, in thousandths of a degree.
    pub phase: i64,
    /// Hundredths of Earth's radius.
    pub radius: i64,
    pub rings: bool,
    pub moons: u32,
    pub habitable: bool,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Claim {
    pub pilot: Address,
    pub ledger: u32,
    pub points: u32,
    /// The claim's number, which is also its certificate's token id.
    pub id: u32,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ClaimedStar {
    pub x: i32,
    pub y: i32,
    pub claim: Claim,
}

#[contracttype]
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Pilot {
    pub stars: u32,
    pub points: u32,
    /// The latest star they claimed. It means nothing while `stars` is 0.
    pub x: i32,
    pub y: i32,
}

#[contractevent]
pub struct Claimed {
    #[topic]
    pub pilot: Address,
    pub x: i32,
    pub y: i32,
    pub points: u32,
}

pub fn system(x: i32, y: i32) -> Option<cosmos::System> {
    cosmos::system_at(x.into(), y.into())
}

/// Rare hot stars and living worlds are worth the most.
fn points(s: &cosmos::System) -> u32 {
    let class = match s.star.class {
        Class::O => 50,
        Class::B => 25,
        Class::A => 10,
        Class::F => 4,
        Class::G => 3,
        Class::K => 2,
        Class::M => 1,
    };
    class + 10 * s.planets.iter().filter(|p| p.habitable()).count() as u32
}

pub fn info(env: &Env, x: i32, y: i32) -> Option<StarInfo> {
    let s = system(x, y)?;
    let mut planets = Vec::new(env);
    for p in s.planets.iter() {
        planets.push_back(PlanetInfo {
            kind: String::from_str(env, p.kind.kind()),
            orbit: p.orbit_mau,
            period: p.period_mdays,
            phase: p.phase_mdeg,
            radius: p.radius_ce,
            rings: p.rings,
            moons: p.moons as u32,
            habitable: p.habitable(),
        });
    }
    Some(StarInfo {
        x,
        y,
        name: String::from_bytes(env, s.name.as_bytes()),
        class: String::from_bytes(env, &[s.star.class.letter() as u8]),
        subclass: s.star.subclass as u32,
        kind: String::from_str(env, s.star.class.kind()),
        rarity: String::from_str(env, s.star.class.rarity()),
        temp_k: s.star.temp_k,
        mass: s.star.mass_ms,
        light: s.star.lum_ms,
        radius: s.star.radius_ms,
        habitable_from: s.zones.hz_inner_mau,
        habitable_to: s.zones.hz_outer_mau,
        frost_line: s.zones.frost_mau,
        planets,
        points: points(&s),
    })
}

pub fn claim(env: &Env, pilot: Address, x: i32, y: i32) -> Result<Claim, Error> {
    pilot.require_auth();
    let key = Key::Claim(x, y);
    if store::has(env, &key) {
        return Err(Error::AlreadyClaimed);
    }
    let points = points(&system(x, y).ok_or(Error::NoStar)?);
    let claim = Claim {
        pilot: pilot.clone(),
        ledger: env.ledger().sequence(),
        points,
        id: store::next(env, &Key::ClaimCount),
    };
    store::set(env, &key, &claim);
    store::set(env, &Key::ClaimAt(claim.id), &(x, y));

    let mut stats = self::pilot(env, &pilot);
    stats.stars += 1;
    stats.points += points;
    (stats.x, stats.y) = (x, y);
    store::set(env, &Key::Pilot(pilot.clone()), &stats);

    certificate::Mint {
        to: pilot.clone(),
        token_id: claim.id,
    }
    .publish(env);
    Claimed {
        pilot,
        x,
        y,
        points,
    }
    .publish(env);
    Ok(claim)
}

pub fn claim_of(env: &Env, x: i32, y: i32) -> Option<Claim> {
    store::get(env, &Key::Claim(x, y))
}

pub fn pilot(env: &Env, pilot: &Address) -> Pilot {
    store::get(env, &Key::Pilot(pilot.clone())).unwrap_or_default()
}

pub fn claim_count(env: &Env) -> u32 {
    store::count(env, &Key::ClaimCount)
}

pub fn claims(env: &Env, start: u32, limit: u32) -> Vec<ClaimedStar> {
    store::page(env, claim_count(env), start, limit, |n| {
        claim_number(env, n)
    })
}

pub fn claim_number(env: &Env, id: u32) -> Option<ClaimedStar> {
    let (x, y) = store::get(env, &Key::ClaimAt(id))?;
    let claim = claim_of(env, x, y)?;
    Some(ClaimedStar { x, y, claim })
}
