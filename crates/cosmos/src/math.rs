/// `floor(sqrt(n))`, by Newton's method on integers.
pub const fn isqrt(n: u64) -> i64 {
    if n < 2 {
        return n as i64;
    }
    // Start above the root: 2^ceil(bits / 2).
    let mut x = 1u64;
    let mut t = n;
    while t > 0 {
        x <<= 1;
        t >>= 2;
    }
    loop {
        let y = (x + n / x) / 2;
        if y >= x {
            return x as i64;
        }
        x = y;
    }
}

/// Interpolates from `a` (sub 0) to `b` (sub 9).
pub(crate) const fn lerp(a: i64, b: i64, sub: i64) -> i64 {
    a + (b - a) * sub / 9
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn isqrt_rounds_down() {
        for (n, want) in [
            (0, 0),
            (1, 1),
            (3, 1),
            (4, 2),
            (99, 9),
            (100, 10),
            (1_000_000_000_000, 1_000_000),
            (u64::MAX, 4_294_967_295),
        ] {
            assert_eq!(isqrt(n), want, "isqrt({n})");
        }
    }
}
