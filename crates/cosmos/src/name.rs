use crate::hash::{Rng, SALT_NAME};

const ONSETS: [&str; 20] = [
    "k", "v", "th", "s", "r", "m", "l", "d", "n", "z", "b", "t", "ph", "qu", "dr", "st", "c", "g",
    "y", "x",
];
const VOWELS: [&str; 10] = ["a", "e", "i", "o", "u", "ae", "ei", "ia", "ou", "y"];
const CODAS: [&str; 10] = ["", "", "", "n", "r", "s", "l", "th", "x", "m"];

/// Three syllables of at most 2 + 2 + 2 letters.
const MAX_LEN: usize = 18;

/// A star's name: plain ASCII, kept inline so that nothing allocates.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Name {
    buf: [u8; MAX_LEN],
    len: u8,
}

impl Name {
    pub fn as_bytes(&self) -> &[u8] {
        &self.buf[..self.len as usize]
    }

    pub fn as_str(&self) -> &str {
        core::str::from_utf8(self.as_bytes()).unwrap_or_default()
    }

    fn push(&mut self, s: &str) {
        for b in s.bytes() {
            self.buf[self.len as usize] = b;
            self.len += 1;
        }
    }
}

fn pick(r: &mut Rng, from: &[&'static str]) -> &'static str {
    from[r.below(from.len() as u64) as usize]
}

/// Gives every system a name that can be said aloud.
pub(crate) fn make(x: i64, y: i64) -> Name {
    let mut r = Rng::for_cell(x, y, SALT_NAME);
    let mut name = Name {
        buf: [0; MAX_LEN],
        len: 0,
    };
    let syllables = r.between(2, 3);
    for i in 0..syllables {
        name.push(pick(&mut r, &ONSETS));
        name.push(pick(&mut r, &VOWELS));
        if i == syllables - 1 || r.percent(30) {
            name.push(pick(&mut r, &CODAS));
        }
    }
    name.buf[0] = name.buf[0].to_ascii_uppercase();
    name
}
