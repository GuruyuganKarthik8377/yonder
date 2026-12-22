//! Proof that this is the same universe as the original Gno package: the
//! expected values below are copied from its own test file.

use cosmos::*;

/// Every generated field of a system, so that any change in the universe shows.
fn fingerprint(s: &System) -> String {
    let (st, z) = (&s.star, &s.zones);
    let mut out = format!(
        "{}|{}{}|{}|{}|{}|{}|{}-{}|{}",
        s.name.as_str(),
        st.class.letter(),
        st.subclass,
        st.temp_k,
        st.mass_ms,
        st.lum_ms,
        st.radius_ms,
        z.hz_inner_mau,
        z.hz_outer_mau,
        z.frost_mau
    );
    for (i, p) in s.planets.iter().enumerate() {
        out += &format!(
            ";{},{},{},{},{},{},{},{}",
            Planets::letter(i),
            p.kind as u8,
            p.orbit_mau,
            p.period_mdays,
            p.phase_mdeg,
            p.radius_ce,
            p.rings,
            p.moons
        );
    }
    out
}

fn mix64(z: u64) -> u64 {
    let z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
    let z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
    z ^ (z >> 31)
}

#[test]
fn golden_systems() {
    for (x, y, want) in [
        (1, 3, "Phabou|M8|2556|122|2|224|42-61|118;b,1,15,1921,222248,151,false,1;c,3,33,6268,45805,178,false,0;d,3,59,14986,105871,149,false,0"),
        (21, 3, "Routhzo|M2|3489|368|24|422|147-212|415;b,1,38,4460,247484,101,false,0;c,0,79,13369,135928,136,false,1;d,2,132,28875,72592,82,false,0;e,6,257,78445,90389,108,false,3;f,9,498,211597,128657,23,false,1"),
        (-7, -7, "Semla|K7|4189|528|77|527|264-381|747;b,1,65,8329,120453,143,false,0;c,0,148,28619,263467,117,false,1;d,5,339,99213,336049,116,false,1;e,6,613,241248,177604,50,false,1;f,9,1075,560255,65697,23,false,0"),
        (-1_000_000, 999_996, "Xiththaem|M9|2400|80|1|179|30-43|83;b,1,15,2372,7113,150,false,0;c,2,25,5104,172622,117,false,0;d,1,46,12740,255797,43,false,0"),
    ] {
        let s = system_at(x, y).unwrap_or_else(|| panic!("no system at ({x}, {y})"));
        assert_eq!(fingerprint(&s), want, "({x}, {y})");
    }
}

#[test]
fn golden_sectors() {
    for (sx, sy, digest, count) in [
        (0, 0, 11970470823572896303u64, 41),
        (-1, -1, 9132455259754292669, 44),
        (62499, -62500, 6523343983427092004, 47), // touches the bottom edge
        (-62500, 62499, 14089350371476008845, 48), // touches the left edge
    ] {
        let (mut h, mut n) = (0, 0);
        for y in sy * SECTOR_SIZE..(sy + 1) * SECTOR_SIZE {
            for x in sx * SECTOR_SIZE..(sx + 1) * SECTOR_SIZE {
                let Some(s) = system_at(x, y) else { continue };
                n += 1;
                for b in fingerprint(&s).bytes() {
                    h = mix64(h ^ u64::from(b));
                }
            }
        }
        assert_eq!((h, n), (digest, count), "sector ({sx}, {sy})");
    }
}

#[test]
fn nothing_lies_outside_the_galaxy() {
    for (x, y) in [
        (MAX_COORD + 1, 0),
        (0, -MAX_COORD - 1),
        (i64::MAX, 0),
        (i64::MIN, i64::MIN),
    ] {
        assert!(!valid(x, y) && !exists(x, y));
        assert!(system_at(x, y).is_none() && class_at(x, y).is_none());
    }
    assert!(valid(MAX_COORD, -MAX_COORD));
}

#[test]
fn systems_are_sane() {
    let mut seen = 0;
    for x in -2000..2000 {
        let Some(s) = system_at(x, 11) else { continue };
        seen += 1;
        assert_eq!(class_at(x, 11), Some(s.star.class));
        let z = s.zones;
        assert!(z.hz_inner_mau <= z.hz_outer_mau && z.hz_outer_mau < z.frost_mau);
        assert!(s
            .name
            .as_str()
            .starts_with(|c: char| c.is_ascii_uppercase()));
        assert!(s
            .planets
            .windows(2)
            .all(|w| w[0].orbit_mau < w[1].orbit_mau));
        assert!(s
            .planets
            .iter()
            .all(|p| p.period_mdays > 0 && p.radius_ce > 0));
    }
    assert!(
        (560..720).contains(&seen),
        "{seen} of 4000 cells hold a star"
    );
}

#[test]
fn sectors_and_distances() {
    for (x, y, want) in [
        (0, 0, (0, 0)),
        (15, 16, (0, 1)),
        (-1, -1, (-1, -1)),
        (-16, -17, (-1, -2)),
        (MAX_COORD, -MAX_COORD, (62500, -62500)),
    ] {
        assert_eq!(sector_of(x, y), want);
    }
    assert_eq!(distance(0, 0, 3, 4), 5);
    assert_eq!(
        distance(-MAX_COORD, -MAX_COORD, MAX_COORD, MAX_COORD),
        2_828_427
    );
}
