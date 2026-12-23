use cosmos::Class;
use soroban_sdk::{contractevent, contracttype, Address, Env, String, Vec};

use crate::certificate::{self, Found};
use crate::error::Error;
use crate::store::{self, Key};
use crate::words;
use crate::PAGE;

const MAX_DEDICATION: u32 = 40;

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

/// A star's discovery. The planets it was made under are not here: `ledger`
/// says where every planet was, so [`cosmos::System::alignment`] works it out.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Claim {
    pub pilot: Address,
    pub ledger: u32,
    pub points: u32,
    /// The certificate this pilot earned before this one. Following it from star
    /// to star lists all of them, and a claim costs the same however many there
    /// are.
    pub before: Option<u64>,
    /// Who the star is dedicated to, in the discoverer's words.
    pub dedicated_to: Option<String>,
    /// When it was claimed, in Unix seconds.
    pub at: u64,
    /// The hunt it was claimed in, if any, and that hunt's title. The title is a
    /// copy, so that a certificate still names its event when the hunt's own
    /// record is gone.
    pub hunt: Option<u32>,
    pub event: Option<String>,
}

/// One star in a pilot's sky.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Discovery {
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

#[contractevent]
pub struct Dedicated {
    #[topic]
    pub pilot: Address,
    pub x: i32,
    pub y: i32,
    pub to: String,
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

pub fn claim(
    env: &Env,
    pilot: Address,
    x: i32,
    y: i32,
    hunt: Option<(u32, String)>,
) -> Result<Claim, Error> {
    pilot.require_auth();
    let key = Key::Claim(x, y);
    if store::has(env, &key) {
        return Err(Error::AlreadyClaimed);
    }
    let points = points(&system(x, y).ok_or(Error::NoStar)?);
    let (hunt, event) = hunt.unzip();
    let mut stats = self::pilot(env, &pilot);
    let claim = Claim {
        pilot: pilot.clone(),
        ledger: env.ledger().sequence(),
        points,
        before: latest(&stats),
        dedicated_to: None,
        at: env.ledger().timestamp(),
        hunt,
        event,
    };
    store::set(env, &key, &claim);

    stats.stars += 1;
    stats.points += points;
    (stats.x, stats.y) = (x, y);
    store::set(env, &Key::Pilot(pilot.clone()), &stats);

    certificate::Mint {
        to: pilot.clone(),
        token_id: certificate::id(x, y),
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

fn latest(p: &Pilot) -> Option<u64> {
    (p.stars > 0).then(|| certificate::id(p.x, p.y))
}

/// How many planets were in line for a claim made at `ledger`, or 0.
pub fn aligned(x: i32, y: i32, ledger: u32) -> u32 {
    system(x, y).map_or(0, |s| s.alignment(ledger) as u32)
}

pub fn dedicate(env: &Env, pilot: Address, x: i32, y: i32, to: String) -> Result<(), Error> {
    pilot.require_auth();
    let mut claim = claim_of(env, x, y).ok_or(Error::NoCertificate)?;
    if claim.pilot != pilot {
        return Err(Error::NotYours);
    }
    if claim.dedicated_to.is_some() {
        return Err(Error::AlreadyDedicated);
    }
    // No marks that a picture or a data file would need to escape, and no dots,
    // so that it cannot be a web address.
    if !words::plain(&to, MAX_DEDICATION, b"-',!?") {
        return Err(Error::BadText);
    }
    claim.dedicated_to = Some(to.clone());
    store::set(env, &Key::Claim(x, y), &claim);
    Dedicated { pilot, x, y, to }.publish(env);
    Ok(())
}

pub fn sky(env: &Env, pilot: &Address, from: Option<u64>, limit: u32) -> Vec<Discovery> {
    let mut stars = Vec::new(env);
    let mut next = from.or_else(|| latest(&self::pilot(env, pilot)));
    while stars.len() < limit.min(PAGE) {
        let found = next.and_then(|id| certificate::find(env, id).ok());
        let Some(Found { x, y, claim }) = found.filter(|f| f.claim.pilot == *pilot) else {
            break;
        };
        next = claim.before;
        stars.push_back(Discovery { x, y, claim });
    }
    stars
}
