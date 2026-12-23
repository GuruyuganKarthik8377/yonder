//! The galaxy for web pages: the very crate the contract runs, behind a few
//! plain functions. `kit/src/galaxy.ts` is the other half.
//!
//! Results are numbers written to one shared buffer, which JavaScript reads.
//! Every value fits a double exactly.
#![cfg_attr(target_arch = "wasm32", no_std)]

use core::cell::UnsafeCell;
use cosmos::{Class, PlanetType, System};

/// Room for one row of stars: 3 numbers each.
const SIZE: usize = 3 * ROW as usize;
/// The most cells one call to [`row`] scans.
const ROW: i32 = 1024;

struct Buffer(UnsafeCell<[f64; SIZE]>);

// SAFETY: a WebAssembly page has one thread, and no function here calls back.
unsafe impl Sync for Buffer {}

static BUFFER: Buffer = Buffer(UnsafeCell::new([0.0; SIZE]));

/// Hands `write` a way to append numbers, and returns how many it wrote.
fn fill(write: impl FnOnce(&mut dyn FnMut(i64))) -> i32 {
    // SAFETY: calls do not nest, so this is the only reference to the buffer.
    let buffer = unsafe { &mut *BUFFER.0.get() };
    let mut n = 0;
    write(&mut |v| {
        buffer[n] = v as f64;
        n += 1;
    });
    n as i32
}

fn system_at(x: i32, y: i32) -> Option<System> {
    cosmos::system_at(x.into(), y.into())
}

#[no_mangle]
pub extern "C" fn buffer() -> *const f64 {
    BUFFER.0.get().cast()
}

/// Writes the system at `(x, y)` and returns the count, or 0 for empty space.
/// `kit/src/galaxy.ts` reads the numbers in this order.
#[no_mangle]
pub extern "C" fn system(x: i32, y: i32) -> i32 {
    let Some(s) = system_at(x, y) else { return 0 };
    fill(|put| {
        let (star, z) = (&s.star, &s.zones);
        for v in [
            star.class as i64,
            star.subclass,
            star.temp_k,
            star.mass_ms,
            star.lum_ms,
            star.radius_ms,
            z.hz_inner_mau,
            z.hz_outer_mau,
            z.frost_mau,
            s.has_comet().into(),
            s.belt_mau().unwrap_or(0),
            s.planets.len() as i64,
        ] {
            put(v);
        }
        for p in s.planets.iter() {
            for v in [
                p.kind as i64,
                p.orbit_mau,
                p.period_mdays,
                p.phase_mdeg,
                p.radius_ce,
                p.rings.into(),
                p.moons,
                p.in_habitable.into(),
                p.habitable().into(),
            ] {
                put(v);
            }
        }
        text(put, s.name.as_str());
    })
}

/// Writes `x, y, class` for each star in the `width` cells from `(x0, y)`, at
/// most [`ROW`] of them, and returns the count of numbers.
#[no_mangle]
pub extern "C" fn row(x0: i32, y: i32, width: i32) -> i32 {
    fill(|put| {
        for x in x0..x0.saturating_add(width.clamp(0, ROW)) {
            if let Some(class) = cosmos::class_at(x.into(), y.into()) {
                put(x.into());
                put(y.into());
                put(class as i64);
            }
        }
    })
}

/// Where planet `i` is at a ledger, in thousandths of a degree; -1 if there is
/// no such planet.
#[no_mangle]
pub extern "C" fn angle(x: i32, y: i32, i: i32, ledger: u32) -> i32 {
    system_at(x, y)
        .and_then(|s| s.planets.get(usize::try_from(i).ok()?).copied())
        .map_or(-1, |p| p.angle_at(ledger) as i32)
}

/// Finds the first ledger from `from` on, within `span` of them, with at least
/// `least` planets in line. Writes the ledger and the number of planets, and
/// returns the count of numbers: 0 if there is none.
#[no_mangle]
pub extern "C" fn next_in_line(x: i32, y: i32, from: u32, span: u32, least: u32) -> i32 {
    let found = system_at(x, y).and_then(|s| {
        (from..from.saturating_add(span))
            .map(|ledger| (ledger, s.in_line(ledger)))
            .find(|(_, planets)| *planets > 0 && *planets >= least as usize)
    });
    fill(|put| {
        if let Some((ledger, planets)) = found {
            put(ledger.into());
            put(planets as i64);
        }
    })
}

/// How many planets were in line for a claim made at `ledger`, or 0.
#[no_mangle]
pub extern "C" fn alignment(x: i32, y: i32, ledger: u32) -> i32 {
    system_at(x, y).map_or(0, |s| s.alignment(ledger) as i32)
}

/// Writes a label as character codes and returns the count. `list` is 0 for
/// class letters, 1 for class descriptions, 2 for class colours, 3 for planet
/// descriptions, 4 for planet colours and 5 for class rarities.
#[no_mangle]
pub extern "C" fn label(list: i32, i: i32) -> i32 {
    let i = i as usize;
    let (class, planet) = (Class::ALL.get(i), PlanetType::ALL.get(i));
    let mut letter = [0; 4];
    let found = match list {
        0 => class.map(|c| &*c.letter().encode_utf8(&mut letter)),
        1 => class.map(|c| c.kind()),
        2 => class.map(|c| c.color()),
        3 => planet.map(|p| p.kind()),
        4 => planet.map(|p| p.color()),
        5 => class.map(|c| c.rarity()),
        _ => None,
    };
    fill(|put| text(put, found.unwrap_or_default()))
}

fn text(put: &mut dyn FnMut(i64), s: &str) {
    s.bytes().for_each(|b| put(b.into()));
}

#[cfg(target_arch = "wasm32")]
#[panic_handler]
fn stop(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}
