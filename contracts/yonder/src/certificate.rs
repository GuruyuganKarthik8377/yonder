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
const GOLD: &str = "#ffd479";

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

    let mut svg = Text::<3072>::new();
    draw(&mut svg, &found, &system);
    let mut json = Text::<5120>::new();
    describe(&mut json, &found, &system, svg.bytes());
    let mut uri = Text::<7168>::new();
    uri.str("data:application/json;base64,")
        .base64(json.bytes());
    Ok(String::from_bytes(env, uri.bytes()))
}

/// SEP-50's metadata. The only words a player chose are a dedication's, and it
/// cannot hold a mark that needs escaping.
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
    out.str("]}");
}

/// Draws a 640 x 400 card: the star at the left edge, its planets in order.
fn draw<const N: usize>(out: &mut Text<N>, found: &Found, s: &cosmos::System) {
    const SUN_Y: i64 = 118;
    let sun = s.star.class.color();
    let frame = frame_color(s.star.class);
    out.str("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 640 400' font-family='Georgia,serif' text-anchor='middle'>")
        .str("<rect width='640' height='400' fill='#070912'/>")
        .str("<rect x='12' y='12' width='616' height='376' rx='8' fill='none' stroke='")
        .str(frame)
        .str("'/>");

    let aligned = s.alignment(found.claim.ledger);
    if aligned > 0 {
        let mark = Line {
            y: 42,
            size: 13,
            color: GOLD,
            spacing: 2,
        };
        mark.open(out)
            .num(aligned as i64)
            .str(" planets in line</text><path d='M83 ")
            .num(SUN_Y)
            .str("H606' stroke='")
            .str(GOLD)
            .str("'/>");
    }

    // Orbits and planets, evenly spaced: this is a portrait, not a map.
    out.str("<clipPath id='c'><path d='M13 13h614v210H13z'/></clipPath><g clip-path='url(#c)'>");
    for (i, p) in s.planets.iter().enumerate() {
        let x = 160 + 58 * i as i64;
        let r = 3 + cosmos::isqrt(p.radius_ce as u64) / 3;
        let ring = if p.habitable() { "#3ddc84" } else { "#2a3350" };
        out.str("<circle cx='13' cy='")
            .num(SUN_Y)
            .str("' r='")
            .num(x - 13);
        out.str("' fill='none' stroke='")
            .str(ring)
            .str("'/><circle cx='")
            .num(x);
        out.str("' cy='").num(SUN_Y).str("' r='").num(r);
        out.str("' fill='").str(p.kind.color()).str("'/>");
        if p.rings {
            out.str("<ellipse cx='").num(x).str("' cy='").num(SUN_Y);
            out.str("' rx='").num(r * 2).str("' ry='").num(r / 2);
            out.str("' fill='none' stroke='#cfd6e6'/>");
        }
    }
    for (r, opacity) in [(104, "15"), (88, "3"), (70, "1")] {
        out.str("<circle cx='13' cy='")
            .num(SUN_Y)
            .str("' r='")
            .num(r);
        out.str("' fill='").str(sun).str("' opacity='");
        out.str(if r == 70 { "" } else { "." })
            .str(opacity)
            .str("'/>");
    }
    out.str("</g>");

    // A dedication gets a line of its own under the name.
    let dedicated_to = &found.claim.dedicated_to;
    let up = if dedicated_to.is_some() { 12 } else { 0 };
    let title = Line {
        y: 252 - up,
        size: 12,
        color: frame,
        spacing: 4,
    };
    title.open(out).str("CERTIFICATE OF DISCOVERY</text>");
    out.str("<text x='606' y='42' font-size='13' text-anchor='end' fill='")
        .str(frame)
        .str("'>")
        .str(s.star.class.rarity())
        .str("</text>");
    let name = Line {
        y: 298 - up,
        size: 40,
        color: "#eef1f8",
        spacing: 3,
    };
    name.open(out).str(s.name.as_str()).str("</text>");
    if let Some(to) = dedicated_to {
        let line = Line {
            y: 312,
            size: 17,
            color: "#ffe3bd",
            spacing: 0,
        };
        line.open(out).str("Dedicated to ").words(to).str("</text>");
    }
    let facts = Line {
        y: 325 + up * 2 / 3,
        size: 14,
        color: "#aab3c8",
        spacing: 0,
    };
    facts
        .open(out)
        .str(s.star.class.letter().encode_utf8(&mut [0; 4]))
        .num(s.star.subclass)
        .str(" ")
        .str(s.star.class.kind())
        .str(" at ")
        .num(found.x.into())
        .str(", ")
        .num(found.y.into())
        .str("</text>");
    let by = Line {
        y: 352,
        size: 13,
        color: "#eef1f8",
        spacing: 0,
    };
    by.open(out)
        .str("Discovered by ")
        .address(&found.claim.pilot)
        .str("</text>");
    let when = Line {
        y: 372,
        size: 11,
        color: "#8a93a8",
        spacing: 0,
    };
    when.open(out)
        .str("Stellar ledger ")
        .num(found.claim.ledger.into())
        .str("</text></svg>");
}

/// The rarer the star, the brighter the frame.
fn frame_color(class: Class) -> &'static str {
    match class {
        Class::O => "#ffd479",
        Class::B => "#c08bff",
        Class::A => "#4fa8ff",
        Class::F | Class::G => "#3ddc84",
        Class::K | Class::M => "#8a93a8",
    }
}

/// A centred line of text on the card.
struct Line {
    y: i64,
    size: i64,
    color: &'static str,
    spacing: i64,
}

impl Line {
    fn open<'a, const N: usize>(&self, out: &'a mut Text<N>) -> &'a mut Text<N> {
        out.str("<text x='320' y='").num(self.y);
        out.str("' font-size='").num(self.size);
        out.str("' letter-spacing='").num(self.spacing);
        out.str("' fill='").str(self.color).str("'>")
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
