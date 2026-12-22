//! Storage keys, and how long entries live.

use soroban_sdk::{contracttype, Address, Env, IntoVal, TryFromVal, Val, Vec};

use crate::PAGE;

#[contracttype]
#[derive(Clone)]
pub enum Key {
    /// How many stars are claimed. Instance storage.
    ClaimCount,
    /// How many hunts exist. Instance storage.
    HuntCount,
    /// The claim on the star at `(x, y)`.
    Claim(i32, i32),
    /// The coordinates of claim number n.
    ClaimAt(u32),
    Pilot(Address),
    Hunt(u32),
    /// Where a finished hunt's star was.
    Reveal(u32),
    /// The hints given during a hunt, oldest first.
    Hints(u32),
    /// Player number n of a hunt.
    Player(u32, u32),
    /// A player's number in a hunt.
    Seat(u32, Address),
}

/// Ledgers close about every 5 seconds.
const DAY: u32 = 17_280;
/// Every write keeps its entry alive this long, which is also mainnet's minimum
/// for a new entry. A hunt lasts at most 90 days, so its records outlive it. An
/// archived entry is not lost: it can be restored.
const LIFE: u32 = 120 * DAY;
const RENEW_BELOW: u32 = 100 * DAY;

pub fn get<T: TryFromVal<Env, Val>>(env: &Env, key: &Key) -> Option<T> {
    env.storage().persistent().get(key)
}

pub fn has(env: &Env, key: &Key) -> bool {
    env.storage().persistent().has(key)
}

pub fn set<T: IntoVal<Env, Val>>(env: &Env, key: &Key, value: &T) {
    let storage = env.storage().persistent();
    storage.set(key, value);
    storage.extend_ttl(key, RENEW_BELOW, LIFE);
}

pub fn count(env: &Env, key: &Key) -> u32 {
    env.storage().instance().get(key).unwrap_or(0)
}

/// Adds one to a counter and returns its old value: the number of the new row.
///
/// It leaves the instance's lifetime alone on purpose. Extending the instance
/// extends the contract's code too, and that costs hundreds of times more than
/// a claim: no player should be handed that bill. Whoever runs the contract
/// extends it from outside (see the README).
pub fn next(env: &Env, key: &Key) -> u32 {
    let n = count(env, key);
    env.storage().instance().set(key, &(n + 1));
    n
}

/// Rows `start..start + limit` of a list of `len` rows, at most [`PAGE`] of them.
pub fn page<T>(
    env: &Env,
    len: u32,
    start: u32,
    limit: u32,
    row: impl Fn(u32) -> Option<T>,
) -> Vec<T>
where
    T: IntoVal<Env, Val> + TryFromVal<Env, Val>,
{
    let mut out = Vec::new(env);
    for n in start..start.saturating_add(limit.min(PAGE)).min(len) {
        if let Some(row) = row(n) {
            out.push_back(row);
        }
    }
    out
}
