//! Certificates of discovery.
//!
//! A claim and its certificate are the same record, so a certificate costs
//! nothing extra and can never disagree with the claim. Its picture is drawn
//! here, from the star's own colours and planets.

use cosmos::Class;
use soroban_sdk::{contractevent, Address, Env, String};

use crate::error::Error;
use crate::star::{self, Claim};

/// SEP-50's mint event.
#[contractevent(data_format = "single-value")]
pub struct Mint {
    #[topic]
    pub to: Address,
    pub token_id: u64,
}

/// A claimed star, as its certificate shows it.
pub struct Found {
    pub x: i32,
    pub y: i32,
    pub claim: Claim,
}

/// Gold, for an alignment.
const GOLD: &str = "#ffcf6a";

/// The width of the galaxy, in cells.
const SIDE: u64 = 2 * cosmos::MAX_COORD as u64 + 1;

/// A star's token id: its place when the galaxy is read row by row. It needs no
/// record of its own, and anyone can work it out.
pub fn id(x: i32, y: i32) -> u64 {
    let from_edge = |c: i32| (i64::from(c) + cosmos::MAX_COORD) as u64;
    from_edge(y) * SIDE + from_edge(x)
}

pub fn find(env: &Env, id: u64) -> Result<Found, Error> {
    if id >= SIDE * SIDE {
        return Err(Error::NoCertificate);
    }
    let from_centre = |n: u64| (n as i64 - cosmos::MAX_COORD) as i32;
    let (x, y) = (from_centre(id % SIDE), from_centre(id / SIDE));
    let claim = star::claim_of(env, x, y).ok_or(Error::NoCertificate)?;
    Ok(Found { x, y, claim })
}

pub fn uri(env: &Env, id: u64) -> Result<String, Error> {
    let found = find(env, id)?;
    let system = star::system(found.x, found.y).ok_or(Error::NoStar)?;

    let mut svg = Text::<4608>::new();
    draw(&mut svg, &found, &system);
    let mut json = Text::<7168>::new();
    describe(&mut json, &found, &system, svg.bytes());
    let mut uri = Text::<9728>::new();
    uri.str("data:application/json;base64,")
        .base64(json.bytes());
    Ok(String::from_bytes(env, uri.bytes()))
}

/// SEP-50's metadata. The only words people chose are a dedication's and an
/// event's title, and neither can hold a mark that needs escaping.
fn describe<const N: usize>(out: &mut Text<N>, found: &Found, s: &cosmos::System, svg: &[u8]) {
    let class = s.star.class;
    out.str(r#"{"name":""#)
        .str(s.name.as_str())
        .str(r#"","description":"Certificate of discovery for "#)
        .str(s.name.as_str())
        .str(", a ")
        .str(class.kind())
        .str(r#" in Yonder. It cannot be sold or moved.","image":"data:image/svg+xml;base64,"#)
        .base64(svg)
        .str(r#"","attributes":[{"trait_type":"Class","value":""#)
        .str(class.letter().encode_utf8(&mut [0; 4]))
        .num(s.star.subclass)
        .str(r#""},{"trait_type":"Rarity","value":""#)
        .str(class.rarity())
        .str(r#""}"#);
    let living = s.planets.iter().filter(|p| p.habitable()).count();
    for (label, value) in [
        ("X", found.x.into()),
        ("Y", found.y.into()),
        ("Planets", s.planets.len() as i64),
        ("Habitable worlds", living as i64),
        ("Points", found.claim.points.into()),
        ("Ledger", found.claim.ledger.into()),
    ] {
        out.str(r#",{"trait_type":""#)
            .str(label)
            .str(r#"","value":"#)
            .num(value)
            .str("}");
    }
    let aligned = s.alignment(found.claim.ledger);
    if aligned > 0 {
        out.str(r#",{"trait_type":"Planets in line","value":"#)
            .num(aligned as i64)
            .str("}");
    }
    if let Some(to) = &found.claim.dedicated_to {
        out.str(r#",{"trait_type":"Dedicated to","value":""#)
            .words(to)
            .str(r#""}"#);
    }
    if let Some(event) = &found.claim.event {
        out.str(r#",{"trait_type":"Event","value":""#)
            .words(event)
            .str(r#""}"#);
    }
    out.str(r#",{"trait_type":"Date","value":""#)
        .date(found.claim.at)
        .str(r#""}"#);
    out.str("]}");
}

/// Where the star stands on the card.
const SUN: (i64, i64) = (320, 131);

/// Draws a 640 x 400 card: the star rising in the middle, and its planets where
/// they were when it was claimed. Orbits are evenly spaced and seen from a
/// little above. The way each planet lies from the star is the true one.
fn draw<const N: usize>(out: &mut Text<N>, found: &Found, s: &cosmos::System) {
    let (class, ledger) = (s.star.class, found.claim.ledger);
    let (sun, (rank, frame)) = (class.color(), rank(class));
    let moment = s.moment(ledger);
    let line = s.line(moment);

    out.str("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 640 400' font-family='Jost,Futura,Century Gothic,sans-serif' font-weight='300' text-anchor='middle'><defs>");
    // Two gradients: the star itself, and its glow.
    let glow = glow(class);
    for (id, color, stops) in [
        (
            "s",
            "#fff",
            [(".5", "1", sun), (".72", ".75", sun), ("1", "0", sun)],
        ),
        (
            "g",
            sun,
            [(".12", ".55", glow), (".4", ".2", glow), ("1", "0", glow)],
        ),
    ] {
        out.str("<radialGradient id='").str(id);
        out.str("'><stop stop-color='").str(color).str("'/>");
        for (offset, opacity, color) in stops {
            out.str("<stop offset='").str(offset);
            out.str("' stop-opacity='").str(opacity);
            out.str("' stop-color='").str(color).str("'/>");
        }
        out.str("</radialGradient>");
    }
    // The night side of a planet, for those left and right of the star.
    for (id, lit) in [("l", "1"), ("r", "0")] {
        out.str("<radialGradient id='")
            .str(id)
            .str("' r='1.1' cy='.4' cx='")
            .str(lit)
            .str("'><stop offset='.35' stop-opacity='0'/><stop offset='1' stop-opacity='.9'/></radialGradient>");
    }
    out.str("</defs><path fill='#07060b' d='M0 0h640v400H0z'/><path stroke='#fff' stroke-opacity='.5' stroke-linecap='round' d='M52 92h0M97 176h0M148 66h0M203 214h0M243 52h0M418 70h0M462 207h0M517 58h0M561 188h0M596 101h0M72 238h0M582 246h0'/>");

    // Everything here is measured from the star. A disc drawn wide and flat is
    // its light along the horizon.
    out.str("<g transform='translate(")
        .num(SUN.0)
        .str(" ")
        .num(SUN.1)
        .str(")'><ellipse rx='300' ry='118' fill='url(#g)' opacity='.8'/><ellipse rx='306' ry='2' fill='url(#s)'/><g fill='none' stroke='#ffe3bd' stroke-opacity='.2'>");
    for (i, p) in s.planets.iter().enumerate() {
        let (wide, tall) = orbit(i);
        out.str("<ellipse rx='").num(wide).str("' ry='").num(tall);
        out.str(if p.habitable() {
            "' stroke='#a9f5cf' stroke-opacity='.6'/>"
        } else {
            "'/>"
        });
    }
    out.str("</g>");
    if let Some((_, angle)) = line {
        let (x, y) = along(s.planets.len(), angle);
        out.str("<path stroke='").str(GOLD).str("' d='M0 0L");
        out.num(x).str(" ").num(y).str("'/>");
    }
    // Planets beyond the star, then the star, then planets on this side of it.
    for near in [false, true] {
        if near {
            out.str("<circle r='").num(27 + 4 * rank);
            out.str("' fill='url(#s)'/>");
        }
        for (i, p) in s.planets.iter().enumerate() {
            let (x, y) = along(i, p.angle_at(moment));
            if (y > 0) != near {
                continue;
            }
            let r = 3 + cosmos::isqrt(p.radius_ce as u64) / 3;
            for fill in [p.kind.color(), if x < 0 { "url(#l)" } else { "url(#r)" }] {
                out.str("<circle cx='").num(x).str("' cy='").num(y);
                out.str("' r='").num(r).str("' fill='").str(fill).str("'/>");
            }
            if p.rings {
                out.str("<ellipse cx='").num(x).str("' cy='").num(y);
                out.str("' rx='").num(r * 2).str("' ry='").num(r / 2);
                out.str("' fill='none' stroke='#e8dcc8'/>");
            }
        }
    }

    // The frame. The rarer the star, the further its corners reach.
    let reach = 18 + 16 * rank;
    out.str("</g><g fill='none' stroke='#ffe3bd' stroke-opacity='.25'><path d='M14 14h612v372H14zM40 330h560'/><path stroke-opacity='1' stroke-width='2' stroke='")
        .str(frame)
        .str("' d='");
    for (x, y, across, down) in [
        (14, 14, 1, 1),
        (626, 14, -1, 1),
        (14, 386, 1, -1),
        (626, 386, -1, -1),
    ] {
        out.str("M").num(x + across * reach).str(" ").num(y);
        out.str("H").num(x).str("v").num(down * reach);
    }
    out.str("'/></g>");

    out.text(320, 47, 12, 4, "#ffe3bd")
        .str("CERTIFICATE OF DISCOVERY</text><text x='40' y='47' font-size='12' letter-spacing='5' fill='#f3eee6' text-anchor='start'>YONDER</text><text x='602' y='47' font-size='12' letter-spacing='2' text-anchor='end' fill='")
        .str(frame)
        .str("'>")
        .upper(class.rarity())
        .str("</text>");
    if let Some((planets, _)) = line {
        out.text(320, 224, 13, 4, GOLD)
            .num(planets as i64)
            .str(" PLANETS IN LINE</text>");
    }
    let name = s.name.as_str();
    let size = if name.len() > 11 { 38 } else { 44 };
    let dedicated_to = &found.claim.dedicated_to;
    let y = if dedicated_to.is_some() { 268 } else { 278 };
    out.str("<g font-weight='200'>")
        .text(320, y, size, 9, "#fff6e8")
        .upper(name)
        .str("</text></g>");
    let (y, size) = if let Some(to) = dedicated_to {
        out.text(320, 316, 16, 0, "#ffe3bd")
            .str("Dedicated to ")
            .words(to)
            .str("</text>");
        (293, 14)
    } else {
        (306, 15)
    };
    out.text(320, y, size, 0, "#f3eee6").str("Discovered ");
    if let Some(event) = &found.claim.event {
        out.str("at ").words(event).str(", ");
    } else {
        out.str("on ");
    }
    out.date(found.claim.at).str("</text>");

    // The record, along the foot.
    out.str("<g text-anchor='start' font-size='10' letter-spacing='2' fill='#c2b09a'><text x='40' y='350'>STAR</text><text x='204' y='350'>PLACE</text><text x='364' y='350'>DISCOVERED BY</text><text x='520' y='350'>LEDGER</text></g><g text-anchor='start' font-size='16' font-weight='400' fill='#f3eee6'><text x='40' y='372'>")
        .str(class.letter().encode_utf8(&mut [0; 4]))
        .num(s.star.subclass)
        .str(" ")
        .str(class.kind())
        .str("</text><text x='204' y='372'>")
        .num(found.x.into())
        .str(", ")
        .num(found.y.into())
        .str("</text><text x='364' y='372'>")
        .address(&found.claim.pilot)
        .str("</text><text x='520' y='372'>")
        .num(ledger.into())
        .str("</text></g></svg>");
}

/// Half the width and height of an orbit on the card, counted from the star.
const fn orbit(i: usize) -> (i64, i64) {
    let wide = 78 + 29 * i as i64;
    (wide, wide * 27 / 100)
}

/// The point on an orbit in a direction, in millidegrees. Turning is
/// anticlockwise, as in the website's view.
pub(crate) fn along(i: usize, angle: i64) -> (i64, i64) {
    let (wide, tall) = orbit(i);
    let part = |half: i64, sine: i64| (half * sine + 500).div_euclid(1000);
    (part(wide, sine(angle + 90_000)), part(tall, -sine(angle)))
}

/// A thousand times the sine of an angle in millidegrees. This is Bhaskara's
/// formula, good to 2 parts in 1000: contracts have no floating point.
fn sine(angle: i64) -> i64 {
    let a = angle.rem_euclid(360_000);
    let half = a % 180_000;
    let p = half * (180_000 - half);
    let sine = 4000 * p / (40_500_000_000 - p);
    if a < 180_000 {
        sine
    } else {
        -sine
    }
}

/// The light around a star. A white one would look grey against the dark, so
/// it gets a sunrise.
fn glow(class: Class) -> &'static str {
    match class {
        Class::A | Class::F | Class::G => "#ffb877",
        _ => class.color(),
    }
}

/// How rare a star is, from 0, and the colour of its frame.
fn rank(class: Class) -> (i64, &'static str) {
    match class {
        Class::O => (4, "#ffcf6a"),
        Class::B => (3, "#cbb0ff"),
        Class::A => (2, "#9cc9ff"),
        Class::F | Class::G => (1, "#a9f5cf"),
        Class::K | Class::M => (0, "#d8cfc2"),
    }
}

/// Text built in place, without allocating. The sizes above leave room for the
/// largest system there can be; running over would stop the call.
struct Text<const N: usize> {
    buf: [u8; N],
    len: usize,
}

impl<const N: usize> Text<N> {
    const fn new() -> Self {
        Text {
            buf: [0; N],
            len: 0,
        }
    }

    fn bytes(&self) -> &[u8] {
        &self.buf[..self.len]
    }

    fn push(&mut self, bytes: &[u8]) -> &mut Self {
        self.buf[self.len..][..bytes.len()].copy_from_slice(bytes);
        self.len += bytes.len();
        self
    }

    fn str(&mut self, s: &str) -> &mut Self {
        self.push(s.as_bytes())
    }

    fn upper(&mut self, s: &str) -> &mut Self {
        for b in s.bytes() {
            self.push(&[b.to_ascii_uppercase()]);
        }
        self
    }

    /// Opens a centred line of text. Letter spacing also follows the last
    /// letter, so the line moves over by half of it.
    fn text(&mut self, x: i64, y: i64, size: i64, spacing: i64, color: &str) -> &mut Self {
        self.str("<text x='").num(x + spacing / 2);
        self.str("' y='").num(y);
        self.str("' font-size='").num(size);
        self.str("' letter-spacing='").num(spacing);
        self.str("' fill='").str(color).str("'>")
    }

    fn num(&mut self, n: i64) -> &mut Self {
        if n < 0 {
            self.push(b"-");
        }
        let (mut digits, mut at, mut left) = ([0u8; 20], 20, n.unsigned_abs());
        loop {
            at -= 1;
            digits[at] = b'0' + (left % 10) as u8;
            left /= 10;
            if left == 0 {
                break;
            }
        }
        self.push(&digits[at..])
    }

    /// The start and end of an address, as wallets show it: `GABCD...WXYZ`.
    fn address(&mut self, a: &Address) -> &mut Self {
        let mut full = [0u8; 56];
        a.to_string().copy_into_slice(&mut full);
        self.push(&full[..5]).push(b"...").push(&full[52..])
    }

    /// A moment in Unix seconds as its day in UTC, such as `28 Dec 2026`. The
    /// sum counts in years that begin in March, so that a leap day comes last.
    fn date(&mut self, at: u64) -> &mut Self {
        let days = at / 86_400 + 719_468;
        let (era, day) = (days / 146_097, days % 146_097);
        let year = (day - day / 1460 + day / 36_524 - day / 146_096) / 365;
        let day = day - (365 * year + year / 4 - year / 100);
        let month = (5 * day + 2) / 153; // 0 is March
        let new_year = u64::from(month >= 10);
        let name = &"MarAprMayJunJulAugSepOctNovDecJanFeb"[3 * month as usize..][..3];
        self.num((day - (153 * month + 2) / 5 + 1) as i64)
            .str(" ")
            .str(name)
            .str(" ")
            .num((400 * era + year + new_year) as i64)
    }

    fn words(&mut self, words: &String) -> &mut Self {
        let n = words.len() as usize;
        words.copy_into_slice(&mut self.buf[self.len..][..n]);
        self.len += n;
        self
    }

    fn base64(&mut self, bytes: &[u8]) -> &mut Self {
        const ABC: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        for chunk in bytes.chunks(3) {
            let mut three = [0u8; 3];
            three[..chunk.len()].copy_from_slice(chunk);
            let n = u32::from_be_bytes([0, three[0], three[1], three[2]]);
            let mut four = [18, 12, 6, 0].map(|shift| ABC[(n >> shift) as usize & 63]);
            four[chunk.len() + 1..].fill(b'=');
            self.push(&four);
        }
        self
    }
}

#[cfg(test)]
pub(crate) fn day(at: u64) -> std::string::String {
    let mut text = Text::<16>::new();
    std::string::String::from_utf8(text.date(at).bytes().to_vec()).unwrap()
}
