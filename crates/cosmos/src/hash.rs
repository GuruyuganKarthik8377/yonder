/// Fixes this universe. Change it and every star moves. "YONDER" in ASCII.
const SEED: u64 = 0x594F_4E44_4552;
/// 2^64 / phi, the usual splitmix step.
const GOLDEN: u64 = 0x9E37_79B9_7F4A_7C15;

// Salts separate the independent random streams drawn for one cell.
pub(crate) const SALT_EXISTS: u64 = 1;
pub(crate) const SALT_STAR: u64 = 2;
pub(crate) const SALT_PLANET: u64 = 3;
pub(crate) const SALT_NAME: u64 = 4;
const SALT_NOISE: u64 = 1000;

/// The splitmix64 finalizer: inputs that differ by one bit give unrelated
/// outputs. Overflow wraps on purpose.
const fn mix64(z: u64) -> u64 {
    let z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    let z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}

/// The fingerprint of cell `(x, y)` for one purpose: salt, then column, then row.
pub(crate) const fn cell_hash(x: i64, y: i64, salt: u64) -> u64 {
    let root = mix64(SEED ^ salt);
    let column = mix64(root ^ (x as u64).wrapping_add(GOLDEN));
    mix64(column ^ (y as u64).wrapping_add(GOLDEN))
}

/// A repeatable pseudo-random number for cell `(x, y)` and index `i`, for
/// decoration. It never touches the streams that define the universe.
pub const fn noise(x: i64, y: i64, i: u64) -> u64 {
    mix64(cell_hash(x, y, SALT_NOISE.wrapping_add(i)))
}

/// A tiny repeatable generator (splitmix64) seeded from a cell's fingerprint.
pub(crate) struct Rng(u64);

impl Rng {
    pub(crate) const fn for_cell(x: i64, y: i64, salt: u64) -> Self {
        Rng(cell_hash(x, y, salt))
    }

    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(GOLDEN);
        mix64(self.0)
    }

    /// A number in `0..n`. The bias is below 1e-12 for the small `n` used here.
    pub(crate) fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }

    /// A number in `lo..=hi`. Draws nothing when there is no choice to make.
    pub(crate) fn between(&mut self, lo: i64, hi: i64) -> i64 {
        if hi <= lo {
            return lo;
        }
        lo + self.below((hi - lo + 1) as u64) as i64
    }

    /// True with probability `p` in 100.
    pub(crate) fn percent(&mut self, p: u64) -> bool {
        self.below(100) < p
    }
}
