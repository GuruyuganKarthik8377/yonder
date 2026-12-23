//! Planets in line.

use cosmos::*;

/// The same count, worked out another way: sort the planets round the circle,
/// go round twice, and slide a window along.
fn slowly(s: &System, ledger: u32) -> (usize, bool) {
    let mut a: Vec<i64> = s.planets.iter().map(|p| p.angle_at(ledger)).collect();
    a.sort();
    let twice: Vec<i64> = a
        .iter()
        .copied()
        .chain(a.iter().map(|x| x + 360_000))
        .collect();
    let near = |i: usize, j: &usize| twice[*j] - twice[i] <= ALIGNED_WITHIN;
    let run = |i: usize| (i..i + a.len()).filter(move |j| near(i, j));
    let best = (0..a.len()).max_by_key(|i| run(*i).count());
    let count = best.map_or(0, |i| run(i).count());
    let across_zero = best.is_some_and(|i| run(i).next_back().is_some_and(|j| j >= a.len()));
    (if count < ALIGNED_MIN { 0 } else { count }, across_zero)
}

#[test]
fn counts_planets_in_line() {
    let (mut aligned, mut across) = (0, 0);
    for x in 40_000..40_600 {
        let Some(s) = system_at(x, 32_000) else {
            continue;
        };
        for ledger in (6_000_000..6_030_000).step_by(7).chain([0, 1, u32::MAX]) {
            let (want, across_zero) = slowly(&s, ledger);
            assert_eq!(s.in_line(ledger), want, "{} at {ledger}", s.name.as_str());
            aligned += usize::from(want > 0);
            across += usize::from(want > 0 && across_zero);
        }
    }
    assert!(aligned > 100 && across > 0, "{aligned} {across}");
}

/// The same numbers are in the contract's tests and in kit/test/galaxy.test.ts.
#[test]
fn an_alignment_counts_for_a_minute() {
    let s = system_at(41213, 33836).unwrap();
    let ledger = 6_000_218;
    assert_eq!((s.in_line(ledger), s.in_line(ledger + 1)), (3, 0));
    let counts = [-1, 0, 11, 12].map(|d| s.alignment(ledger.saturating_add_signed(d)));
    assert_eq!(counts, [0, 3, 3, 0]);
    s.alignment(0); // the first ledgers have fewer before them
}
