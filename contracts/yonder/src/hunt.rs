//! Star hunts.
//!
//! The hidden star must stay hidden even though everything on the chain is
//! public, and a finder's answer must be useless to anyone who copies it:
//!
//! 1. The organiser's browser turns the star's coordinates into a signing key
//!    (slowly, so that trying many stars is expensive) and the hunt stores only
//!    its public half, the *lock*.
//! 2. A player who flies to the right star works out the same key, and signs
//!    their own address with it. That signature is the answer.
//! 3. The contract checks the signature against the lock. It never learns the
//!    coordinates, and the answer works for that player in that hunt only.
//!
//! 4. After the end the organiser reveals the coordinates. The contract cannot
//!    afford the slow step, so each visitor's browser checks that they open the
//!    lock, and with it that the hunt could be won.
//!
//! What it cannot stop: a finder telling a friend, one person playing with
//! several accounts, or an organiser winning their own hunt.
//!
//! Two players who meet can join their home stars. Both have to agree, but only
//! one sends anything. The first signs "I will meet someone in this hunt" and
//! shows it as a code. Whoever scans the code adds their own signature, and both
//! reach the contract in one call. Stellar itself sees to it that the first
//! signature works once and soon runs out. It cannot see whether the two are in
//! the same room: a code can be photographed and sent on while it lasts.

use soroban_sdk::{
    contractevent, contracttype, symbol_short, token::TokenClient, xdr::ToXdr, Address, Bytes,
    BytesN, Env, IntoVal, String, Vec,
};

use crate::certificate;
use crate::error::Error;
use crate::star::{self, Claim};
use crate::store::{self, Key};
use crate::words::{fits, plain};

const MAX_PLACES: u32 = 1000;
/// Their addresses share one record, which Stellar limits to 64 KiB.
const MAX_PLAYERS: u32 = 1000;
const MAX_SECONDS: u64 = 30 * 24 * 60 * 60;
const MAX_TITLE: u32 = 60;
const MAX_CLUE: u32 = 280;
const MAX_NICKNAME: u32 = 20;
const MAX_HINT: u32 = 140;
const MAX_HINTS: u32 = 10;

/// Where an organiser says the star was. Check it against the hunt's lock.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Place {
    pub x: i32,
    pub y: i32,
}

/// What an organiser chooses.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NewHunt {
    /// The event's name. It goes on every certificate earned there.
    pub title: String,
    pub clue: String,
    /// The public key only someone at the hidden star can sign for.
    pub lock: BytesN<32>,
    /// The asset the prizes are paid in. XLM reaches any account. For others,
    /// such as USDC, a finder's account must have opted in (a trustline) first,
    /// or `solve` fails and they can try again.
    pub token: Address,
    /// The prize for each finder, in the asset's smallest unit. May be 0.
    pub prize: i128,
    /// How many finders win.
    pub places: u32,
    /// When the hunt closes, in Unix seconds.
    pub ends_at: u64,
    /// How many certificates of discovery a player needs to join. 0 lets
    /// everyone in.
    pub min_stars: u32,
    /// Whether the website may show it on the map of events. Everything about a
    /// hunt is public either way.
    pub listed: bool,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Hunt {
    pub organiser: Address,
    pub rules: NewHunt,
    pub started_at: u64,
    /// How many people joined.
    pub players: u32,
    /// How many of them found the star.
    pub finders: u32,
    pub refunded: bool,
}

/// Extra help the organiser gives while a hunt runs.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Hint {
    pub at: u64,
    pub text: String,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Player {
    pub address: Address,
    pub nickname: String,
    pub joined_at: u64,
    /// The certificate they earned here, for their home star.
    pub home: Option<u64>,
    /// When they claimed it; 0 until then.
    pub settled_at: u64,
    /// 1 for the first finder, 2 for the second; 0 while still looking.
    pub place: u32,
    /// When they found the star; 0 while still looking.
    pub solved_at: u64,
    /// The home stars of the people they met here, as certificate ids, in the
    /// order they met. Each meeting is in both people's records.
    pub met: Vec<u64>,
}

#[contractevent]
pub struct Opened {
    #[topic]
    pub hunt_id: u32,
    pub organiser: Address,
}

#[contractevent]
pub struct Joined {
    #[topic]
    pub hunt_id: u32,
    pub player: Address,
}

#[contractevent]
pub struct Met {
    #[topic]
    pub hunt_id: u32,
    pub a: Address,
    pub b: Address,
}

#[contractevent]
pub struct Solved {
    #[topic]
    pub hunt_id: u32,
    pub player: Address,
    pub place: u32,
}

#[contractevent]
pub struct Refunded {
    #[topic]
    pub hunt_id: u32,
    pub amount: i128,
}

#[contractevent]
pub struct Hinted {
    #[topic]
    pub hunt_id: u32,
    pub text: String,
}

#[contractevent]
pub struct Revealed {
    #[topic]
    pub hunt_id: u32,
    pub x: i32,
    pub y: i32,
}

pub fn create(env: &Env, organiser: Address, rules: NewHunt) -> Result<u32, Error> {
    organiser.require_auth();
    let now = env.ledger().timestamp();
    if rules.ends_at <= now || rules.ends_at - now > MAX_SECONDS {
        return Err(Error::BadEnd);
    }
    // A title is drawn on certificates, so it follows a dedication's rules.
    if !plain(&rules.title, MAX_TITLE, b"-',!?:()") || !fits(&rules.clue, MAX_CLUE) {
        return Err(Error::BadText);
    }
    if rules.prize < 0 || rules.places == 0 || rules.places > MAX_PLACES {
        return Err(Error::BadPrize);
    }
    let total = rules
        .prize
        .checked_mul(rules.places.into())
        .ok_or(Error::BadPrize)?;

    let id = store::next(env, &Key::HuntCount);
    let token = rules.token.clone();
    let hunt = Hunt {
        organiser: organiser.clone(),
        rules,
        started_at: now,
        players: 0,
        finders: 0,
        refunded: false,
    };
    store::set(env, &Key::Hunt(id), &hunt);
    pay(
        env,
        &token,
        &organiser,
        &env.current_contract_address(),
        total,
    );
    Opened {
        hunt_id: id,
        organiser,
    }
    .publish(env);
    Ok(id)
}

pub fn join(env: &Env, id: u32, player: Address, nickname: String) -> Result<(), Error> {
    player.require_auth();
    let mut hunt = open(env, id)?;
    let key = Key::Player(id, player.clone());
    if store::has(env, &key) {
        return Err(Error::AlreadyJoined);
    }
    if hunt.players >= MAX_PLAYERS {
        return Err(Error::HuntFull);
    }
    if !plain(&nickname, MAX_NICKNAME, b"-_") {
        return Err(Error::BadText);
    }
    if star::pilot(env, &player).stars < hunt.rules.min_stars {
        return Err(Error::NotEnoughStars);
    }
    let row = Player {
        address: player.clone(),
        nickname,
        joined_at: env.ledger().timestamp(),
        home: None,
        settled_at: 0,
        place: 0,
        solved_at: 0,
        met: Vec::new(env),
    };
    store::set(env, &key, &row);
    let mut crew = crew(env, id);
    crew.push_back(player.clone());
    store::set(env, &Key::Crew(id), &crew);
    hunt.players += 1;
    store::set(env, &Key::Hunt(id), &hunt);
    Joined {
        hunt_id: id,
        player,
    }
    .publish(env);
    Ok(())
}

pub fn settle(env: &Env, id: u32, player: Address, x: i32, y: i32) -> Result<Claim, Error> {
    let hunt = open(env, id)?;
    let key = Key::Player(id, player.clone());
    let mut row: Player = store::get(env, &key).ok_or(Error::NotJoined)?;
    if row.home.is_some() {
        return Err(Error::AlreadySettled);
    }
    // This checks the player's signature.
    let claim = star::claim(env, player, x, y, Some((id, hunt.rules.title)))?;
    row.home = Some(certificate::id(x, y));
    row.settled_at = claim.at;
    store::set(env, &key, &row);
    Ok(claim)
}

pub fn meet(env: &Env, id: u32, a: Address, b: Address) -> Result<(), Error> {
    if a == b {
        return Err(Error::OnlyYou);
    }
    // `a` signed before knowing who would come, so only for the hunt.
    a.require_auth_for_args((id,).into_val(env));
    b.require_auth();
    open(env, id)?;
    let (a_key, b_key) = (Key::Player(id, a.clone()), Key::Player(id, b.clone()));
    let mut a_row: Player = store::get(env, &a_key).ok_or(Error::NotJoined)?;
    let mut b_row: Player = store::get(env, &b_key).ok_or(Error::NotJoined)?;
    let a_star = a_row.home.ok_or(Error::NoHomeStar)?;
    let b_star = b_row.home.ok_or(Error::NoHomeStar)?;
    if a_row.met.contains(b_star) {
        return Err(Error::AlreadyMet);
    }
    a_row.met.push_back(b_star);
    b_row.met.push_back(a_star);
    store::set(env, &a_key, &a_row);
    store::set(env, &b_key, &b_row);
    Met { hunt_id: id, a, b }.publish(env);
    Ok(())
}

pub fn solve(env: &Env, id: u32, player: Address, signature: BytesN<64>) -> Result<u32, Error> {
    player.require_auth();
    let mut hunt = open(env, id)?;
    let row_key = Key::Player(id, player.clone());
    let mut row: Player = store::get(env, &row_key).ok_or(Error::NotJoined)?;
    if row.place != 0 {
        return Err(Error::AlreadySolved);
    }
    if hunt.finders >= hunt.rules.places {
        return Err(Error::NoPlacesLeft);
    }
    // A wrong answer stops the whole call here.
    env.crypto()
        .ed25519_verify(&hunt.rules.lock, &answer(env, id, &player), &signature);

    hunt.finders += 1;
    row.place = hunt.finders;
    row.solved_at = env.ledger().timestamp();
    store::set(env, &row_key, &row);
    store::set(env, &Key::Hunt(id), &hunt);
    pay(
        env,
        &hunt.rules.token,
        &env.current_contract_address(),
        &player,
        hunt.rules.prize,
    );
    Solved {
        hunt_id: id,
        player,
        place: row.place,
    }
    .publish(env);
    Ok(row.place)
}

/// Names the contract, the hunt and the player, so that an answer is no use in
/// another hunt, on another network or to another player.
pub fn answer(env: &Env, id: u32, player: &Address) -> Bytes {
    let contract = env.current_contract_address();
    (symbol_short!("yonder"), contract, id, player.clone()).to_xdr(env)
}

pub fn refund(env: &Env, id: u32) -> Result<i128, Error> {
    let mut hunt = get(env, id).ok_or(Error::NoHunt)?;
    if env.ledger().timestamp() < hunt.rules.ends_at {
        return Err(Error::HuntStillOpen);
    }
    if hunt.refunded {
        return Err(Error::AlreadyRefunded);
    }
    let amount = hunt.rules.prize * i128::from(hunt.rules.places - hunt.finders);
    hunt.refunded = true;
    store::set(env, &Key::Hunt(id), &hunt);
    pay(
        env,
        &hunt.rules.token,
        &env.current_contract_address(),
        &hunt.organiser,
        amount,
    );
    Refunded {
        hunt_id: id,
        amount,
    }
    .publish(env);
    Ok(amount)
}

pub fn hint(env: &Env, id: u32, text: String) -> Result<(), Error> {
    let hunt = open(env, id)?;
    hunt.organiser.require_auth();
    let mut all = hints(env, id);
    if !fits(&text, MAX_HINT) {
        return Err(Error::BadText);
    }
    if all.len() >= MAX_HINTS {
        return Err(Error::TooManyHints);
    }
    all.push_back(Hint {
        at: env.ledger().timestamp(),
        text: text.clone(),
    });
    store::set(env, &Key::Hints(id), &all);
    Hinted { hunt_id: id, text }.publish(env);
    Ok(())
}

pub fn hints(env: &Env, id: u32) -> Vec<Hint> {
    store::get(env, &Key::Hints(id)).unwrap_or_else(|| Vec::new(env))
}

/// The organiser may reveal again, to put a typing mistake right.
pub fn reveal(env: &Env, id: u32, x: i32, y: i32) -> Result<(), Error> {
    let hunt = get(env, id).ok_or(Error::NoHunt)?;
    hunt.organiser.require_auth();
    if env.ledger().timestamp() < hunt.rules.ends_at {
        return Err(Error::HuntStillOpen);
    }
    if !cosmos::exists(x.into(), y.into()) {
        return Err(Error::NoStar);
    }
    store::set(env, &Key::Reveal(id), &Place { x, y });
    Revealed { hunt_id: id, x, y }.publish(env);
    Ok(())
}

pub fn get(env: &Env, id: u32) -> Option<Hunt> {
    store::get(env, &Key::Hunt(id))
}

pub fn revealed(env: &Env, id: u32) -> Option<Place> {
    store::get(env, &Key::Reveal(id))
}

pub fn count(env: &Env) -> u32 {
    store::count(env, &Key::HuntCount)
}

fn crew(env: &Env, id: u32) -> Vec<Address> {
    store::get(env, &Key::Crew(id)).unwrap_or_else(|| Vec::new(env))
}

pub fn players(env: &Env, id: u32, start: u32, limit: u32) -> Vec<Player> {
    let crew = crew(env, id);
    store::page(env, crew.len(), start, limit, |n| {
        store::get(env, &Key::Player(id, crew.get(n)?))
    })
}

/// A hunt that is still running.
fn open(env: &Env, id: u32) -> Result<Hunt, Error> {
    let hunt = get(env, id).ok_or(Error::NoHunt)?;
    if env.ledger().timestamp() >= hunt.rules.ends_at {
        return Err(Error::HuntOver);
    }
    Ok(hunt)
}

fn pay(env: &Env, token: &Address, from: &Address, to: &Address, amount: i128) {
    if amount > 0 {
        TokenClient::new(env, token).transfer(from, to, &amount);
    }
}
