use std::string::ToString;

use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::testutils::{storage::Persistent as _, Address as _, Events as _, Ledger as _};
use soroban_sdk::testutils::{MockAuth, MockAuthInvoke};
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::xdr::ToXdr;
use soroban_sdk::{Address, BytesN, Env, IntoVal, String, Val};

use crate::store::Key;
use crate::{Error, NewHunt, Pilot, Place, Yonder, YonderClient, PAGE};

const START: u64 = 1_800_000_000;
const HOUR: u64 = 3600;
const RICH: i128 = 1_000_000;
const XLM: i64 = 10_000_000; // in stroops

struct World {
    env: Env,
    yonder: YonderClient<'static>,
    token: Address,
    organiser: Address,
    /// The key hidden at the star.
    key: SigningKey,
}

impl World {
    fn new() -> Self {
        Self::with(|env| env.register(Yonder, ()))
    }

    fn with(register: impl Fn(&Env) -> Address) -> Self {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(START);
        let yonder = YonderClient::new(&env, &register(&env));
        let issuer = Address::generate(&env);
        let token = env.register_stellar_asset_contract_v2(issuer).address();
        let organiser = Address::generate(&env);
        StellarAssetClient::new(&env, &token).mint(&organiser, &RICH);
        World {
            yonder,
            token,
            organiser,
            key: SigningKey::from_bytes(&[7; 32]),
            env,
        }
    }

    fn text(&self, s: &str) -> String {
        String::from_str(&self.env, s)
    }

    fn rules(&self) -> NewHunt {
        NewHunt {
            title: self.text("The 2026 Orbit"),
            clue: self.text("A small red sun with three worlds"),
            lock: BytesN::from_array(&self.env, &self.key.verifying_key().to_bytes()),
            token: self.token.clone(),
            prize: 100,
            places: 2,
            ends_at: START + HOUR,
            min_stars: 0,
            listed: true,
        }
    }

    fn hunt(&self) -> u32 {
        self.yonder.create_hunt(&self.organiser, &self.rules())
    }

    fn joined(&self, hunt: u32, nickname: &str) -> Address {
        let player = Address::generate(&self.env);
        self.yonder.join(&hunt, &player, &self.text(nickname));
        player
    }

    fn sign(&self, key: &SigningKey, hunt: u32, player: &Address) -> BytesN<64> {
        let message: std::vec::Vec<u8> = self.yonder.answer(&hunt, player).iter().collect();
        BytesN::from_array(&self.env, &key.sign(&message).to_bytes())
    }

    fn balance(&self, who: &Address) -> i128 {
        TokenClient::new(&self.env, &self.token).balance(who)
    }

    fn wait(&self, seconds: u64) {
        let now = self.env.ledger().timestamp();
        self.env.ledger().set_timestamp(now + seconds);
    }
}

// --- Stars ---------------------------------------------------------------

#[test]
fn the_contract_works_out_a_star() {
    let w = World::new();
    let s = w.yonder.star(&1, &3).unwrap();
    assert_eq!(s.name, w.text("Phabou"));
    assert_eq!((s.class, s.subclass), (w.text("M"), 8));
    assert_eq!((s.temp_k, s.mass, s.light, s.radius), (2556, 122, 2, 224));
    assert_eq!(
        (s.habitable_from, s.habitable_to, s.frost_line),
        (42, 61, 118)
    );
    assert_eq!((s.planets.len(), s.points), (3, 1));
    let b = s.planets.get(0).unwrap();
    assert_eq!(b.kind, w.text("barren world"));
    assert_eq!(
        (b.orbit, b.period, b.phase, b.radius),
        (15, 1921, 222248, 151)
    );
    assert_eq!((b.rings, b.moons, b.habitable), (false, 1, false));
    assert!(w.yonder.star(&0, &0).is_none() || cosmos::exists(0, 0));
    assert!(w.yonder.star(&i32::MAX, &i32::MIN).is_none());
}

#[test]
fn living_worlds_are_worth_more() {
    let w = World::new();
    // Giaryy: class G (3 points) with one habitable world (10).
    let s = w.yonder.star(&41213, &33836).unwrap();
    assert_eq!((s.name, s.points), (w.text("Giaryy"), 13));
}

#[test]
fn the_first_claim_is_for_good() {
    let w = World::new();
    let (ana, ben) = (Address::generate(&w.env), Address::generate(&w.env));
    assert!(w.yonder.claim_of(&1, &3).is_none());
    let claim = w.yonder.claim(&ana, &1, &3);
    assert_eq!((claim.pilot.clone(), claim.points), (ana.clone(), 1));

    for pilot in [&ana, &ben] {
        assert_eq!(
            w.yonder.try_claim(pilot, &1, &3),
            Err(Ok(Error::AlreadyClaimed))
        );
    }
    assert_eq!(w.yonder.claim_of(&1, &3), Some(claim));
    assert_eq!(w.yonder.pilot(&ben), Pilot::default());

    w.yonder.claim(&ana, &41213, &33836);
    assert_eq!(
        w.yonder.pilot(&ana),
        Pilot {
            stars: 2,
            points: 14,
            x: 41213,
            y: 33836
        }
    );
}

#[test]
fn empty_space_cannot_be_claimed() {
    let w = World::new();
    let pilot = Address::generate(&w.env);
    let empty = (0..).find(|x| !cosmos::exists((*x).into(), 0)).unwrap();
    for (x, y) in [(empty, 0), (1_000_001, 0), (i32::MIN, i32::MAX)] {
        assert_eq!(w.yonder.try_claim(&pilot, &x, &y), Err(Ok(Error::NoStar)));
    }
}

// --- Certificates ----------------------------------------------------------

/// Opens a certificate the way a wallet would: its JSON, and its picture.
fn open_certificate(uri: &String) -> (serde_json::Value, std::string::String) {
    use base64::{engine::general_purpose::STANDARD, Engine};
    let decode = |uri: &str, kind: &str| {
        let data = uri.strip_prefix(&std::format!("data:{kind};base64,"));
        std::string::String::from_utf8(STANDARD.decode(data.unwrap()).unwrap()).unwrap()
    };
    let json: serde_json::Value =
        serde_json::from_str(&decode(&uri.to_string(), "application/json")).unwrap();
    let svg = decode(json["image"].as_str().unwrap(), "image/svg+xml");
    (json, svg)
}

#[test]
fn every_claim_is_a_certificate() {
    let w = World::new();
    let (ana, ben) = (Address::generate(&w.env), Address::generate(&w.env));
    w.yonder.claim(&ana, &1, &3);
    w.yonder.claim(&ben, &41213, &33836);
    let (phabou, giaryy) = (w.yonder.token_id(&1, &3), w.yonder.token_id(&41213, &33836));
    assert_eq!(
        (w.yonder.owner_of(&phabou), w.yonder.owner_of(&giaryy)),
        (ana.clone(), ben)
    );
    assert_eq!(w.yonder.balance(&ana), 1);
    assert_eq!(w.yonder.get_approved(&phabou), None);

    let (json, svg) = open_certificate(&w.yonder.token_uri(&giaryy));
    assert_eq!(json["name"], "Giaryy");
    let traits = json["attributes"].as_array().unwrap();
    let value = |name| &traits.iter().find(|t| t["trait_type"] == name).unwrap()["value"];
    assert_eq!((value("Class"), value("X")), (&"G0".into(), &41213.into()));
    assert_eq!(value("Rarity"), "Uncommon");
    assert!(svg.contains(">UNCOMMON<"));
    assert_eq!((value("Planets"), value("Points")), (&8.into(), &13.into()));
    assert!(svg.contains("CERTIFICATE OF DISCOVERY") && svg.contains(">GIARYY<"));

    let last = 2_000_001u64 * 2_000_001 - 1;
    assert_eq!(w.yonder.token_id(&-1_000_000, &-1_000_000), 0);
    assert_eq!(w.yonder.token_id(&1_000_000, &1_000_000), last);
    assert_eq!(phabou, 1_000_003 * 2_000_001 + 1_000_001);
    for missing in [0, phabou + 1, last, last + 1, u64::MAX] {
        assert_eq!(
            w.yonder.try_owner_of(&missing),
            Err(Ok(Error::NoCertificate))
        );
        assert_eq!(
            w.yonder.try_token_uri(&missing),
            Err(Ok(Error::NoCertificate))
        );
        assert_eq!(
            w.yonder.try_get_approved(&missing),
            Err(Ok(Error::NoCertificate))
        );
    }
}

#[test]
fn a_certificate_cannot_be_moved() {
    let w = World::new();
    let (ana, ben) = (Address::generate(&w.env), Address::generate(&w.env));
    w.yonder.claim(&ana, &1, &3);
    let id = w.yonder.token_id(&1, &3);
    let refused = Err(Ok(Error::NotTransferable));
    assert_eq!(w.yonder.try_transfer(&ana, &ben, &id), refused);
    assert_eq!(w.yonder.try_transfer_from(&ben, &ana, &ben, &id), refused);
    assert_eq!(w.yonder.try_approve(&ana, &ben, &id, &1000), refused);
    assert_eq!(w.yonder.try_approve_for_all(&ana, &ben, &1000), refused);
    assert!(!w.yonder.is_approved_for_all(&ana, &ben));
    assert_eq!(w.yonder.owner_of(&id), ana);
}

/// The text buffers have fixed sizes, so draw many stars, including the biggest
/// systems at the far corners, and check that each picture is valid.
#[test]
fn every_kind_of_star_gets_a_valid_certificate() {
    let w = World::new();
    const START_LEDGER: u32 = u32::MAX - 10_000_000;
    let ana = Address::generate(&w.env);
    let (mut seen, mut most, mut longest) = (std::collections::BTreeSet::new(), 0, 0);
    let corner = (-1_000_000..-999_900).flat_map(|x| (-1_000_000..-999_900).map(move |y| (x, y)));
    let middle = (-600..600).flat_map(|x| (-20..20).map(move |y| (x, y)));
    let blue_giant = (-208, 1363);
    for (x, y) in corner.chain(middle).chain([blue_giant]) {
        let Some(s) = cosmos::system_at(x.into(), y.into()) else {
            continue;
        };
        let rings = s.planets.iter().filter(|p| p.rings).count();
        // One of each class and size, and every system with many rings.
        if !seen.insert((s.star.class, s.planets.len())) && rings < 4 {
            continue;
        }
        w.env.cost_estimate().budget().reset_unlimited();
        // Alignments, dedications and events only make the text longer.
        let line_up = (START_LEDGER..START_LEDGER + 40_000).find(|l| s.in_line(*l) > 0);
        w.env
            .ledger()
            .set_sequence_number(line_up.unwrap_or(START_LEDGER));
        let mut rules = w.rules();
        (rules.title, rules.prize) = (w.text(&"W".repeat(60)), 0);
        let id = w.yonder.create_hunt(&w.organiser, &rules);
        w.yonder.join(&id, &ana, &w.text("Ana"));
        w.yonder.settle(&id, &ana, &x, &y);
        w.yonder.dedicate(&ana, &x, &y, &w.text(&"W".repeat(40)));
        let id = w.yonder.token_id(&x, &y);
        let uri = w.yonder.token_uri(&id);
        let (_, svg) = open_certificate(&uri);
        roxmltree::Document::parse(&svg).unwrap();
        assert!(svg.ends_with("</svg>"));
        most = most.max(svg.len());
        longest = longest.max(uri.len());
    }
    assert!(seen.iter().any(|(class, _)| *class == cosmos::Class::O));
    let (_, svg) = open_certificate(&w.yonder.token_uri(&w.yonder.token_id(&-208, &1363)));
    assert!(svg.contains(">TAKUX<") && svg.contains(">LEGENDARY<"));
    assert!(seen.len() > 30, "only {} kinds of star", seen.len());
    std::println!(
        "{} kinds, largest picture {most}, longest uri {longest}",
        seen.len()
    );
}

/// Three of Giaryy's planets line up at this ledger, and at none in the
/// two minutes before. The website's tests use the same one.
const ALIGNED_AT: u32 = 6_000_218;

#[test]
fn a_claim_during_an_alignment_is_marked() {
    let w = World::new();
    let ana = Address::generate(&w.env);
    let (x, y) = (41213, 33836);
    assert_eq!(w.yonder.aligned(&x, &y, &(ALIGNED_AT - 1)), 0);
    for in_time in [0, 11] {
        assert_eq!(w.yonder.aligned(&x, &y, &(ALIGNED_AT + in_time)), 3);
    }
    assert_eq!(w.yonder.aligned(&0, &0, &ALIGNED_AT), 0); // no star there

    w.env.ledger().set_timestamp(1_798_416_000);
    let mut rules = w.rules();
    (rules.title, rules.ends_at) = (w.text("Our first workshop"), 1_798_417_000);
    let hunt = w.yonder.create_hunt(&w.organiser, &rules);
    w.yonder.join(&hunt, &ana, &w.text("Ana"));
    w.env.ledger().set_sequence_number(ALIGNED_AT + 11);
    w.yonder.settle(&hunt, &ana, &x, &y);
    w.yonder.claim(&ana, &1, &3);
    w.env.ledger().set_sequence_number(ALIGNED_AT + 5000);
    w.yonder
        .dedicate(&ana, &x, &y, &w.text("Amma, who loved the sky"));
    let certificate = |x, y| open_certificate(&w.yonder.token_uri(&w.yonder.token_id(&x, &y)));
    let (json, svg) = certificate(x, y); // the mark stays when the planets move on
    assert!(svg.contains(">3 PLANETS IN LINE<"));
    assert!(svg.contains(">Discovered at Our first workshop, 28 Dec 2026<"));
    assert!(json.to_string().contains("Planets in line"));
    assert!(!certificate(1, 3).1.contains("IN LINE"));
    if std::env::var_os("SAMPLE").is_some() {
        std::fs::write("../../docs/certificate.svg", svg).unwrap(); // the README's picture
        std::fs::create_dir_all("../../target/samples").unwrap();
        for (x, y) in [(1, 3), (-208, 1363), (40218, 32237), (-1_000_000, 999_996)] {
            let _ = w.yonder.try_claim(&ana, &x, &y);
            let path = std::format!("../../target/samples/{x},{y}.svg");
            std::fs::write(path, certificate(x, y).1).unwrap();
        }
    }
}

/// The contract has no floating point, so check its turning against the real thing.
#[test]
fn planets_are_drawn_where_they_were() {
    for i in 0..cosmos::MAX_PLANETS {
        let (wide, _) = crate::certificate::along(i, 0);
        let (_, up) = crate::certificate::along(i, 90_000);
        for angle in (-360_000..720_000).step_by(997) {
            let (x, y) = crate::certificate::along(i, angle);
            let (sin, cos) = (angle as f64 / 1000.0).to_radians().sin_cos();
            let off = (x as f64 - wide as f64 * cos).hypot(y as f64 - up as f64 * sin);
            assert!(off < 1.3, "orbit {i} at {angle}: off by {off}");
        }
    }
}

#[test]
fn a_star_can_be_dedicated_once() {
    let w = World::new();
    let (ana, ben) = (Address::generate(&w.env), Address::generate(&w.env));
    let dedicate = |who: &Address, to: &str| w.yonder.try_dedicate(who, &1, &3, &w.text(to));
    assert_eq!(dedicate(&ana, "Amma"), Err(Ok(Error::NoCertificate)));
    w.yonder.claim(&ana, &1, &3);
    assert_eq!(dedicate(&ben, "Ben"), Err(Ok(Error::NotYours)));
    let long = "x".repeat(41);
    for bad in [
        "",
        "  ",
        "!?",
        "<b>",
        "a\"b",
        "a&b",
        "a\\b",
        "site.com",
        "new\nline",
        "caf\u{e9}",
        &long,
    ] {
        assert_eq!(dedicate(&ana, bad), Err(Ok(Error::BadText)), "{bad:?}");
    }
    let words = "Amma, who's 60 today - many more to come!";
    assert_eq!(words.len(), 41);
    let words = &words[..40];
    assert_eq!(dedicate(&ana, words), Ok(Ok(())));
    assert_eq!(dedicate(&ana, "Ben"), Err(Ok(Error::AlreadyDedicated)));

    let (json, svg) = open_certificate(&w.yonder.token_uri(&w.yonder.token_id(&1, &3)));
    roxmltree::Document::parse(&svg).unwrap();
    assert!(svg.contains(&std::format!(">Dedicated to {words}<")));
    assert!(json.to_string().contains(words));
    // Nothing else about the claim changed.
    assert_eq!(w.yonder.owner_of(&w.yonder.token_id(&1, &3)), ana);
    assert_eq!(w.yonder.pilot(&ana).stars, 1);
}

#[test]
fn a_pilots_sky_lists_every_star() {
    let w = World::new();
    let (ana, ben) = (Address::generate(&w.env), Address::generate(&w.env));
    assert_eq!(w.yonder.sky(&ana, &None, &10).len(), 0);
    let stars: std::vec::Vec<i32> = (1..)
        .filter(|x| cosmos::exists((*x).into(), 3))
        .take(60)
        .collect();
    for x in &stars {
        w.env.cost_estimate().budget().reset_unlimited();
        w.yonder.claim(&ana, x, &3);
    }
    w.yonder.claim(&ben, &41213, &33836);

    // Newest first, a page at a time.
    let first = w.yonder.sky(&ana, &None, &u32::MAX);
    assert_eq!(first.len(), PAGE);
    let last = first.last().unwrap();
    let second = w.yonder.sky(&ana, &last.claim.before, &PAGE);
    let mut found: std::vec::Vec<i32> = first.iter().chain(second.iter()).map(|d| d.x).collect();
    found.reverse();
    assert_eq!(found, stars);
    assert_eq!(second.last().unwrap().claim.before, None);

    // Ben's holds only his own, and Ana's stars are not his to list.
    assert_eq!(w.yonder.sky(&ben, &None, &10).len(), 1);
    let hers = Some(w.yonder.token_id(&stars[0], &3));
    assert_eq!(w.yonder.sky(&ben, &hers, &10).len(), 0);
}

// --- Hunts ---------------------------------------------------------------

#[test]
fn a_hunt_from_start_to_finish() {
    let w = World::new();
    let id = w.hunt();
    assert_eq!((id, w.yonder.hunt_count()), (0, 1));
    assert_eq!(w.balance(&w.organiser), RICH - 200);
    assert_eq!(w.balance(&w.yonder.address), 200);

    let ana = w.joined(id, "Ana");
    w.joined(id, "Ben_2");
    w.wait(90);
    let place = w.yonder.solve(&id, &ana, &w.sign(&w.key, id, &ana));
    assert!(!w.env.events().all().events().is_empty());
    assert_eq!(place, 1);
    assert_eq!(w.balance(&ana), 100);

    let players = w.yonder.players(&id, &0, &10);
    let (first, second) = (players.get(0).unwrap(), players.get(1).unwrap());
    assert_eq!(first.nickname, w.text("Ana"));
    assert_eq!((first.place, first.solved_at - first.joined_at), (1, 90));
    assert_eq!((second.place, second.solved_at), (0, 0));

    // One prize was left: after the end it goes back, once.
    assert_eq!(w.yonder.try_refund(&id), Err(Ok(Error::HuntStillOpen)));
    w.wait(HOUR);
    assert_eq!(w.yonder.refund(&id), 100);
    assert_eq!(w.balance(&w.organiser), RICH - 100);
    assert_eq!(w.balance(&w.yonder.address), 0);
    assert_eq!(w.yonder.try_refund(&id), Err(Ok(Error::AlreadyRefunded)));
    let hunt = w.yonder.hunt(&id).unwrap();
    assert_eq!((hunt.players, hunt.finders, hunt.refunded), (2, 1, true));
}

#[test]
fn a_copied_answer_is_useless() {
    let w = World::new();
    let id = w.hunt();
    let (ana, thief) = (w.joined(id, "Ana"), w.joined(id, "Thief"));
    let answer = w.sign(&w.key, id, &ana);
    // The thief sees Ana's answer on its way and sends it first.
    assert!(w.yonder.try_solve(&id, &thief, &answer).is_err());
    assert_eq!(w.balance(&thief), 0);
    assert_eq!(w.yonder.solve(&id, &ana, &answer), 1);
}

#[test]
fn an_answer_works_in_one_hunt_and_one_contract_only() {
    let w = World::new();
    let (first, second) = (w.hunt(), w.hunt()); // the same hidden star twice
    let ana = w.joined(first, "Ana");
    w.yonder.join(&second, &ana, &w.text("Ana"));
    let answer = w.sign(&w.key, first, &ana);
    assert!(w.yonder.try_solve(&second, &ana, &answer).is_err());

    let copy = YonderClient::new(&w.env, &w.env.register(Yonder, ()));
    assert_ne!(copy.answer(&first, &ana), w.yonder.answer(&first, &ana));
}

#[test]
fn a_wrong_star_wins_nothing() {
    let w = World::new();
    let id = w.hunt();
    let ana = w.joined(id, "Ana");
    let wrong = w.sign(&SigningKey::from_bytes(&[8; 32]), id, &ana);
    assert!(w.yonder.try_solve(&id, &ana, &wrong).is_err());
    assert_eq!(w.yonder.hunt(&id).unwrap().finders, 0);
    // A failed try does not lock the player out.
    assert_eq!(w.yonder.solve(&id, &ana, &w.sign(&w.key, id, &ana)), 1);
}

#[test]
fn prizes_are_won_once_and_run_out() {
    let w = World::new();
    let id = w.hunt();
    let [ana, ben, cem] = ["Ana", "Ben", "Cem"].map(|n| w.joined(id, n));
    let solve = |p: &Address| w.yonder.try_solve(&id, p, &w.sign(&w.key, id, p));
    assert_eq!(solve(&ana), Ok(Ok(1)));
    assert_eq!(solve(&ana), Err(Ok(Error::AlreadySolved)));
    assert_eq!(solve(&ben), Ok(Ok(2)));
    assert_eq!(solve(&cem), Err(Ok(Error::NoPlacesLeft)));
    assert_eq!([&ana, &ben, &cem].map(|p| w.balance(p)), [100, 100, 0]);
    w.wait(HOUR);
    assert_eq!(w.yonder.refund(&id), 0);
}

/// A transaction names the records it will touch before it runs. If Ben's depend
/// on whether Ana got in first, only one of them can succeed in a busy moment:
/// that once let 1 of 20 people join.
#[test]
fn people_acting_together_do_not_collide() {
    let records_ben_makes = |ana_goes_first: bool| {
        let w = World::new();
        let id = w.hunt();
        let (ana, ben) = (Address::generate(&w.env), Address::generate(&w.env));
        let act = |who: &Address, name: &str, x| {
            w.yonder.join(&id, who, &w.text(name));
            w.yonder.settle(&id, who, &x, &3);
        };
        let records = || -> std::collections::BTreeSet<std::string::String> {
            w.env.as_contract(&w.yonder.address, || {
                let all = w.env.storage().persistent().all();
                all.keys()
                    .iter()
                    .map(|k| std::format!("{:?}", k.to_xdr(&w.env)))
                    .collect()
            })
        };
        // The first player also makes the hunt's crew list, so let someone else.
        w.joined(id, "Zoe");
        if ana_goes_first {
            act(&ana, "Ana", 1);
        }
        let before = records();
        act(&ben, "Ben", 21);
        &records() - &before
    };
    let made = records_ben_makes(false);
    assert_eq!(made.len(), 3); // his seat, his claim and his score
    assert_eq!(made, records_ben_makes(true));
}

#[test]
fn a_star_claimed_at_an_event_says_so() {
    let w = World::new();
    let mut rules = w.rules();
    rules.title = w.text("Stellar Workshop (Chennai): Day 1!");
    rules.ends_at = START + 400 * HOUR;
    let id = w.yonder.create_hunt(&w.organiser, &rules);
    let [ana, ben] = ["Ana", "Ben"].map(|n| w.joined(id, n));
    let outsider = Address::generate(&w.env);
    let settle = |who: &Address, x| w.yonder.try_settle(&id, who, &x, &3).map(|_| ());
    assert_eq!(settle(&outsider, 1), Err(Ok(Error::NotJoined)));
    w.wait(40);
    assert_eq!(settle(&ana, 1), Ok(()));
    assert_eq!(settle(&ana, 21), Err(Ok(Error::AlreadySettled)));
    // A refusal leaves Ben free to pick another.
    assert_eq!(settle(&ben, 1), Err(Ok(Error::AlreadyClaimed)));
    assert_eq!(w.yonder.players(&id, &1, &1).get(0).unwrap().home, None);
    assert_eq!(settle(&ben, 21), Ok(()));

    // Her home here stays put when she claims another star.
    w.yonder.claim(&ana, &41213, &33836);
    let row = w.yonder.players(&id, &0, &1).get(0).unwrap();
    assert_eq!(row.home, Some(w.yonder.token_id(&1, &3)));
    assert_eq!(row.settled_at - row.joined_at, 40);
    assert_eq!(w.yonder.pilot(&ana).stars, 2);

    let claim = w.yonder.claim_of(&1, &3).unwrap();
    assert_eq!((claim.hunt, claim.event), (Some(id), Some(rules.title)));
    assert_eq!(claim.at, START + 40);
    let certificate = |x, y| open_certificate(&w.yonder.token_uri(&w.yonder.token_id(&x, &y)));
    let (json, svg) = certificate(1, 3); // START is 08:00 on 15 January 2027
    roxmltree::Document::parse(&svg).unwrap();
    assert!(svg.contains(">Discovered at Stellar Workshop (Chennai): Day 1!, 15 Jan 2027<"));
    let traits = json["attributes"].to_string();
    assert!(traits.contains("Stellar Workshop (Chennai)") && traits.contains("15 Jan 2027"));
    let (json, svg) = certificate(41213, 33836);
    assert!(svg.contains(">Discovered on 15 Jan 2027<") && !json.to_string().contains("Event"));

    w.wait(400 * HOUR);
    let late = w.yonder.try_settle(&id, &ben, &41, &3);
    assert_eq!(late, Err(Ok(Error::HuntOver)));
    if std::env::var_os("SAMPLE").is_some() {
        std::fs::create_dir_all("../../target/samples").unwrap();
        std::fs::write("../../target/samples/event.svg", certificate(21, 3).1).unwrap();
        w.yonder
            .dedicate(&ana, &1, &3, &w.text("Amma, who loved the sky"));
        std::fs::write("../../target/samples/both.svg", certificate(1, 3).1).unwrap();
    }
}

#[test]
fn dates_are_right() {
    for (at, day) in [
        (0, "1 Jan 1970"),
        (951_782_399, "28 Feb 2000"),
        (951_782_400, "29 Feb 2000"),
        (1_798_675_200, "31 Dec 2026"),
        (1_798_761_599, "31 Dec 2026"),
        (1_798_761_600, "1 Jan 2027"),
        (4_107_542_400, "1 Mar 2100"),
    ] {
        assert_eq!(crate::certificate::day(at), day);
    }
}

#[test]
fn joining_and_solving_have_rules() {
    let w = World::new();
    let id = w.hunt();
    let ana = w.joined(id, "Ana");
    let outsider = Address::generate(&w.env);
    assert_eq!(
        w.yonder.try_join(&id, &ana, &w.text("Ana again")),
        Err(Ok(Error::AlreadyJoined))
    );
    assert_eq!(
        w.yonder
            .try_solve(&id, &outsider, &w.sign(&w.key, id, &outsider)),
        Err(Ok(Error::NotJoined))
    );
    for bad in [
        "",
        "   ",
        "<b>hi</b>",
        "a name that is too long",
        "new\nline",
        "caf\u{e9}",
    ] {
        assert_eq!(
            w.yonder.try_join(&id, &outsider, &w.text(bad)),
            Err(Ok(Error::BadText)),
            "{bad:?}"
        );
    }
    assert_eq!(
        w.yonder.try_join(&9, &outsider, &w.text("Ben")),
        Err(Ok(Error::NoHunt))
    );

    // The last second still counts; the end does not.
    w.wait(HOUR - 1);
    w.yonder.join(&id, &outsider, &w.text("Ben"));
    w.wait(1);
    assert_eq!(
        w.yonder.try_solve(&id, &ana, &w.sign(&w.key, id, &ana)),
        Err(Ok(Error::HuntOver))
    );
    assert_eq!(
        w.yonder
            .try_join(&id, &Address::generate(&w.env), &w.text("Late")),
        Err(Ok(Error::HuntOver))
    );
}

#[test]
fn a_hunt_needs_sensible_rules() {
    let w = World::new();
    let long = |n| w.text(&"x".repeat(n));
    let check = |change: &dyn Fn(&mut NewHunt), want| {
        let mut rules = w.rules();
        change(&mut rules);
        let got = w.yonder.try_create_hunt(&w.organiser, &rules);
        assert_eq!(got, Err(Ok(want)));
    };
    check(&|r| r.ends_at = START, Error::BadEnd);
    check(&|r| r.ends_at = START + 91 * 24 * HOUR, Error::BadEnd);
    check(&|r| r.ends_at = u64::MAX, Error::BadEnd);
    check(&|r| r.title = long(0), Error::BadText);
    check(&|r| r.title = long(61), Error::BadText);
    check(&|r| r.title = w.text("Night & day"), Error::BadText);
    check(&|r| r.title = w.text("<b>Night</b>"), Error::BadText);
    check(&|r| r.clue = long(281), Error::BadText);
    check(&|r| r.prize = -1, Error::BadPrize);
    check(&|r| r.places = 0, Error::BadPrize);
    check(&|r| r.places = 1001, Error::BadPrize);
    check(&|r| r.prize = i128::MAX, Error::BadPrize);

    // Promising more than they hold opens nothing and takes nothing.
    let mut rules = w.rules();
    rules.prize = RICH;
    assert!(w.yonder.try_create_hunt(&w.organiser, &rules).is_err());
    assert_eq!((w.yonder.hunt_count(), w.balance(&w.organiser)), (0, RICH));

    // A hunt just for fun needs no money.
    rules.prize = 0;
    let id = w.yonder.create_hunt(&w.organiser, &rules);
    let ana = w.joined(id, "Ana");
    assert_eq!(w.yonder.solve(&id, &ana, &w.sign(&w.key, id, &ana)), 1);
}

#[test]
fn some_hunts_are_for_certificate_holders() {
    let w = World::new();
    let mut rules = w.rules();
    rules.min_stars = 2;
    let id = w.yonder.create_hunt(&w.organiser, &rules);
    let ana = Address::generate(&w.env);
    let join = || w.yonder.try_join(&id, &ana, &w.text("Ana"));
    assert_eq!(join(), Err(Ok(Error::NotEnoughStars)));
    w.yonder.claim(&ana, &1, &3);
    assert_eq!(join(), Err(Ok(Error::NotEnoughStars)));
    w.yonder.claim(&ana, &21, &3);
    assert_eq!(join(), Ok(Ok(())));
    assert_eq!(w.yonder.solve(&id, &ana, &w.sign(&w.key, id, &ana)), 1);
}

#[test]
fn an_organiser_can_help_while_the_hunt_runs() {
    let w = World::new();
    let id = w.hunt();
    assert_eq!(w.yonder.hints(&id).len(), 0);
    let hint = |s: &str| w.yonder.try_hint(&id, &w.text(s));
    w.wait(60);
    assert_eq!(hint("A comet is falling towards it"), Ok(Ok(())));
    assert_eq!(hint(""), Err(Ok(Error::BadText)));
    assert_eq!(hint(&"x".repeat(141)), Err(Ok(Error::BadText)));
    for _ in 1..10 {
        assert_eq!(hint(&"x".repeat(140)), Ok(Ok(())));
    }
    assert_eq!(hint("One more"), Err(Ok(Error::TooManyHints)));
    let first = w.yonder.hints(&id).get(0).unwrap();
    assert_eq!(first.at, START + 60);
    assert_eq!(first.text, w.text("A comet is falling towards it"));

    let next = w.hunt();
    w.env.set_auths(&[]);
    assert!(w.yonder.try_hint(&next, &w.text("Hi")).is_err());
    w.env.mock_all_auths();
    w.wait(HOUR);
    let late = w.yonder.try_hint(&next, &w.text("Late"));
    assert_eq!(late, Err(Ok(Error::HuntOver)));
    let nowhere = w.yonder.try_hint(&99, &w.text("Hi"));
    assert_eq!(nowhere, Err(Ok(Error::NoHunt)));
}

/// A player with the star at `(x, 3)` as their home.
fn at_home(w: &World, hunt: u32, nickname: &str, x: i32) -> Address {
    let player = w.joined(hunt, nickname);
    w.yonder.settle(&hunt, &player, &x, &3);
    player
}

#[test]
fn two_people_who_meet_join_their_stars() {
    let w = World::new();
    let id = w.hunt();
    let (ana, ben) = (at_home(&w, id, "Ana", 1), at_home(&w, id, "Ben", 21));
    let chi = at_home(&w, id, "Chi", star_after(21));
    w.yonder.meet(&id, &ana, &ben);
    w.yonder.meet(&id, &chi, &ana);

    let star = |x| w.yonder.token_id(&x, &3);
    let met: std::vec::Vec<std::vec::Vec<u64>> = w
        .yonder
        .players(&id, &0, &PAGE)
        .iter()
        .map(|p| p.met.iter().collect())
        .collect();
    let chis = star(star_after(21));
    assert_eq!(
        met,
        [
            std::vec![star(21), chis],
            std::vec![star(1)],
            std::vec![star(1)]
        ]
    );
}

/// The next star along the row `y = 3`.
fn star_after(x: i32) -> i32 {
    (x + 1..).find(|x| cosmos::exists((*x).into(), 3)).unwrap()
}

#[test]
fn meeting_has_rules() {
    let w = World::new();
    let id = w.hunt();
    let (ana, ben) = (at_home(&w, id, "Ana", 1), at_home(&w, id, "Ben", 21));
    let (dee, nobody) = (w.joined(id, "Dee"), Address::generate(&w.env));
    let refused = |a, b, why| assert_eq!(w.yonder.try_meet(&id, a, b), Err(Ok(why)));
    refused(&ana, &ana, Error::OnlyYou);
    refused(&ana, &nobody, Error::NotJoined);
    refused(&nobody, &ana, Error::NotJoined);
    refused(&ana, &dee, Error::NoHomeStar);
    refused(&dee, &ana, Error::NoHomeStar);
    w.yonder.meet(&id, &ana, &ben);
    refused(&ana, &ben, Error::AlreadyMet);
    refused(&ben, &ana, Error::AlreadyMet); // the same meeting, the other way round
    assert_eq!(w.yonder.try_meet(&9, &ana, &ben), Err(Ok(Error::NoHunt)));
    w.wait(HOUR);
    refused(&dee, &ben, Error::HuntOver);
}

/// The first person signs for the hunt alone, the second for the whole call.
#[test]
fn both_people_must_agree_to_meet() {
    let w = World::new();
    let (id, other) = (w.hunt(), w.hunt());
    let (ana, ben) = (at_home(&w, id, "Ana", 1), at_home(&w, id, "Ben", 21));
    let whole = (id, ana.clone(), ben.clone()).into_val(&w.env);
    let signed = |args: &soroban_sdk::Vec<Val>| MockAuthInvoke {
        contract: &w.yonder.address,
        fn_name: "meet",
        args: args.clone(),
        sub_invokes: &[],
    };
    let tried = |by_ana: Option<u32>, by_ben: bool| {
        let calls = [
            by_ana.map(|hunt| (&ana, signed(&(hunt,).into_val(&w.env)))),
            by_ben.then(|| (&ben, signed(&whole))),
        ];
        let auths: std::vec::Vec<MockAuth> = calls
            .iter()
            .flatten()
            .map(|(address, invoke)| MockAuth { address, invoke })
            .collect();
        w.yonder.mock_auths(&auths).try_meet(&id, &ana, &ben)
    };
    assert!(tried(Some(id), false).is_err());
    assert!(tried(None, true).is_err());
    assert!(tried(Some(other), true).is_err()); // a code from another hunt
    assert_eq!(tried(Some(id), true), Ok(Ok(())));
}

#[test]
fn hunts_do_not_share_money() {
    let w = World::new();
    let (first, second) = (w.hunt(), w.hunt());
    for name in ["Ana", "Ben"] {
        let p = w.joined(first, name);
        w.yonder.solve(&first, &p, &w.sign(&w.key, first, &p));
    }
    w.wait(HOUR);
    assert_eq!(w.yonder.refund(&first), 0);
    assert_eq!(w.balance(&w.yonder.address), 200);
    assert_eq!(w.yonder.refund(&second), 200);
}

#[test]
fn nobody_can_act_for_someone_else() {
    let w = World::new();
    let id = w.hunt();
    let ana = w.joined(id, "Ana");
    let answer = w.sign(&w.key, id, &ana);
    let ben = Address::generate(&w.env);
    w.yonder.claim(&ana, &21, &3);
    w.env.set_auths(&[]); // from here on nobody has signed anything
    assert!(w.yonder.try_claim(&ana, &1, &3).is_err());
    assert!(w.yonder.try_settle(&id, &ana, &1, &3).is_err());
    assert!(w.yonder.try_dedicate(&ana, &21, &3, &w.text("Me")).is_err());
    assert!(w.yonder.try_join(&id, &ben, &w.text("Ben")).is_err());
    assert!(w.yonder.try_solve(&id, &ana, &answer).is_err());
    assert!(w.yonder.try_create_hunt(&w.organiser, &w.rules()).is_err());
    // A refund needs no signature: it can only pay the organiser.
    w.wait(HOUR);
    assert_eq!(w.yonder.refund(&id), 200);
    assert_eq!(w.balance(&w.organiser), RICH);
}

#[test]
fn the_star_is_revealed_after_the_end() {
    let w = World::new();
    let id = w.hunt();
    assert_eq!(w.yonder.revealed(&id), None);
    let refused = |x, y, why| assert_eq!(w.yonder.try_reveal(&id, &x, &y), Err(Ok(why)));
    refused(1, 3, Error::HuntStillOpen);
    w.wait(HOUR);
    refused(1_000_001, 0, Error::NoStar);
    assert_eq!(w.yonder.try_reveal(&9, &1, &3), Err(Ok(Error::NoHunt)));
    w.yonder.reveal(&id, &21, &3);
    w.yonder.reveal(&id, &1, &3); // a correction
    assert_eq!(w.yonder.revealed(&id), Some(Place { x: 1, y: 3 }));
    assert_eq!(w.yonder.refund(&id), 200); // the two do not get in each other's way
    assert!(w.yonder.revealed(&id).is_some());

    w.env.set_auths(&[]);
    assert!(w.yonder.try_reveal(&id, &21, &3).is_err());
}

/// The website shows a claimed star's beacon as bright as its record has life
/// left on Stellar, so a claim must start with 45 days.
#[test]
fn a_claim_starts_with_45_days_of_light() {
    let w = World::new();
    let pilot = Address::generate(&w.env);
    w.yonder.claim(&pilot, &1, &3);
    w.env.as_contract(&w.yonder.address, || {
        let storage = w.env.storage().persistent();
        for key in [Key::Claim(1, 3), Key::Pilot(pilot.clone())] {
            assert_eq!(storage.get_ttl(&key), 45 * 17_280);
        }
    });
}

#[test]
fn lists_come_in_pages() {
    let w = World::new();
    let id = w.hunt();
    for i in 0..PAGE + 5 {
        w.joined(id, &std::format!("p{i}"));
    }
    assert_eq!(w.yonder.players(&id, &0, &u32::MAX).len(), PAGE);
    let rest = w.yonder.players(&id, &PAGE, &PAGE);
    assert_eq!(rest.len(), 5);
    assert_eq!(rest.get(4).unwrap().nickname, w.text("p54"));
    assert_eq!(w.yonder.players(&id, &u32::MAX, &u32::MAX).len(), 0);
    assert_eq!(w.yonder.players(&9, &0, &10).len(), 0);
}

/// The browser code in `kit/` made this lock and signature for the star at
/// (1, 3), and `kit/test/hunt.test.ts` checks that it still does. If either side
/// changes, finders could no longer win.
#[test]
fn an_answer_made_by_the_website_wins() {
    let hex =
        |b: &[u8]| -> std::string::String { b.iter().map(|b| std::format!("{b:02x}")).collect() };
    let unhex = |s: &str| -> std::vec::Vec<u8> {
        (0..s.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap())
            .collect()
    };
    let address = |env: &Env, s| Address::from_string(&String::from_str(env, s));
    let w = World::with(|env| {
        let id = address(
            env,
            "CABQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGCK3",
        );
        env.register_at(&id, Yonder, ())
    });
    let lock = "fb8eb9860998ca459339f0fb0c81edaed825dbcc9336d341c75ecbd821ef00b4";
    let mut rules = w.rules();
    rules.lock = BytesN::from_array(&w.env, &unhex(lock).try_into().unwrap());
    rules.prize = 0; // this player's account has not opted in to the test asset
    let id = w.yonder.create_hunt(&w.organiser, &rules);
    let player = address(
        &w.env,
        "GCATS5YOVB6ROX2WUNKGNQ2MP3GMXDMKSG2O4N5CLX3A6W4PZGZZI55U",
    );
    w.yonder.join(&id, &player, &w.text("Ana"));

    let message: std::vec::Vec<u8> = w.yonder.answer(&id, &player).iter().collect();
    assert_eq!(hex(&message), "0000001000000001000000040000000f00000006796f6e64657200000000001200000001030303030303030303030303030303030303030303030303030303030303030300000003000000000000001200000000000000008139770ea87d175f56a35466c34c7ecccb8d8a91b4ee37a25df60f5b8fc9b394");
    let signature = "aba13de409cedba60274ec896bd49c803ada65ee99f93e9f23f4f13309974e3de003c060f5fc71eccc3a5396df16bbafb62e9104da358a4fd82f64d523e71706";
    let signature = BytesN::from_array(&w.env, &unhex(signature).try_into().unwrap());
    assert_eq!(w.yonder.solve(&id, &player, &signature), 1);
}

/// The website looks these records up by key to read a beacon.
#[test]
fn the_website_knows_the_storage_keys() {
    let env = Env::default();
    let hex = |key: Key| -> std::string::String {
        key.to_xdr(&env)
            .iter()
            .map(|b| std::format!("{b:02x}"))
            .collect()
    };
    // The same values are in kit/test/beacon.test.ts.
    assert_eq!(
        hex(Key::Claim(1, -3)),
        "0000001000000001000000030000000f00000005436c61696d000000000000040000000100000004fffffffd"
    );
    let player = "GCATS5YOVB6ROX2WUNKGNQ2MP3GMXDMKSG2O4N5CLX3A6W4PZGZZI55U";
    let pilot = Key::Pilot(Address::from_string(&String::from_str(&env, player)));
    assert_eq!(
        hex(Key::Hunt(2)),
        "0000001000000001000000020000000f0000000448756e740000000300000002"
    );
    assert_eq!(
        hex(Key::Hints(2)),
        "0000001000000001000000020000000f0000000548696e74730000000000000300000002"
    );
    assert_eq!(
        hex(Key::Crew(2)),
        "0000001000000001000000020000000f00000004437265770000000300000002"
    );
    let seat = Key::Player(2, Address::from_string(&String::from_str(&env, player)));
    assert_eq!(hex(seat), "0000001000000001000000030000000f00000006506c61796572000000000003000000020000001200000000000000008139770ea87d175f56a35466c34c7ecccb8d8a91b4ee37a25df60f5b8fc9b394");
    assert_eq!(hex(pilot), "0000001000000001000000020000000f0000000550696c6f740000000000001200000000000000008139770ea87d175f56a35466c34c7ecccb8d8a91b4ee37a25df60f5b8fc9b394");
}

// --- Cost ------------------------------------------------------------------

/// Runs the real compiled contract and prints what each call uses. Stellar
/// allows 400 million instructions per transaction.
#[test]
#[ignore = "run `stellar contract build` first"]
fn cost_of_each_call() {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../target/wasm32v1-none/release/yonder.wasm"
    );
    let wasm = std::fs::read(path).expect("no yonder.wasm: run `stellar contract build`");
    std::println!("contract size: {} bytes", wasm.len());
    let w = World::with(|env| env.register(wasm.as_slice(), ()));
    let used = |what: &str| {
        let r = w.env.cost_estimate().resources();
        let fee = w.env.cost_estimate().fee().total;
        std::println!(
            "{what:<28} {:>11} instructions {:>9} memory {:>3} writes {:>6} bytes {:>9} stroops",
            r.instructions,
            r.mem_bytes,
            r.write_entries,
            r.write_bytes,
            fee
        );
        assert!(r.instructions < 40_000_000, "{what} is too expensive");
        assert!(fee < 5 * XLM, "{what} would cost a player {fee} stroops");
    };
    let ana = Address::generate(&w.env);
    w.yonder.star(&1, &3);
    used("star, 3 planets");
    w.yonder.star(&41213, &33836);
    used("star, 8 planets");
    w.yonder.claim(&ana, &41213, &33836);
    used("claim");
    w.yonder.token_uri(&w.yonder.token_id(&41213, &33836));
    used("token_uri, 8 planets");
    w.yonder.aligned(&41213, &33836, &ALIGNED_AT);
    used("aligned, 8 planets");
    w.yonder
        .dedicate(&ana, &41213, &33836, &w.text(&"W".repeat(40)));
    used("dedicate");
    let more = (1..).filter(|x| cosmos::exists((*x).into(), 3));
    for x in more.take(PAGE as usize) {
        w.yonder.claim(&ana, &x, &3);
    }
    used("claim, with 50 stars");
    w.yonder.sky(&ana, &None, &PAGE);
    used("sky, a full page");
    let id = w.hunt();
    used("create_hunt");
    w.yonder.join(&id, &ana, &w.text("Ana"));
    used("join");
    w.yonder.settle(&id, &ana, &-208, &1363);
    used("settle");
    w.yonder.token_uri(&w.yonder.token_id(&-208, &1363));
    used("token_uri, from an event");
    w.yonder.hint(&id, &w.text("A comet is falling towards it"));
    used("hint");
    let ben = at_home(&w, id, "Ben", star_after(3_000));
    w.yonder.meet(&id, &ana, &ben);
    used("meet");
    let answer = w.sign(&w.key, id, &ana);
    w.yonder.solve(&id, &ana, &answer);
    used("solve");
    for i in 1..PAGE {
        w.joined(id, &std::format!("p{i}"));
    }
    w.yonder.players(&id, &0, &PAGE);
    used("players, a full page");
    w.wait(HOUR);
    w.yonder.refund(&id);
    used("refund");
    w.yonder.reveal(&id, &1, &3);
    used("reveal");
}
