//! Yonder on Stellar: claim stars, and hunt for hidden ones.
//!
//! The galaxy is computed by the `cosmos` crate and never stored. This contract
//! keeps only what people do in it:
//!
//! - **Claims.** The first pilot to claim a star is its discoverer for good.
//! - **Hunts.** An organiser hides prizes at a star and shares a clue. Whoever
//!   finds the star is paid straight away; what nobody wins goes back.
//! - **Meetings.** Two players who meet can join their stars. Both sign, in one
//!   transaction, and the lines between them become the event's constellation.
//! - **Certificates.** Every claim is also a non-fungible token (SEP-50) that
//!   cannot be moved. The contract draws its picture, so nothing is hosted.
//! - **Alignments.** Planets move with Stellar's ledgers. A star claimed as its
//!   planets line up has that on its certificate for good.
//! - **Events.** A star claimed during a hunt has the hunt's name and the date on
//!   its certificate, and keeps its place in the hunt's constellation.
//!
//! There is no owner and no admin: nobody can change a claim or touch a prize.
#![no_std]
#[cfg(test)]
extern crate std;

mod certificate;
mod error;
mod hunt;
mod star;
mod store;
#[cfg(test)]
mod test;
mod words;

pub use error::Error;
pub use hunt::{Hint, Hunt, NewHunt, Place, Player};
pub use star::{Claim, Discovery, Pilot, PlanetInfo, StarInfo};

use soroban_sdk::{contract, contractimpl, Address, Bytes, BytesN, Env, String, Vec};

/// The most rows one call to a list function returns.
pub const PAGE: u32 = 50;

#[contract]
pub struct Yonder;

#[contractimpl]
impl Yonder {
    // --- Stars ---------------------------------------------------------------

    /// Works out the star at `(x, y)` from its coordinates alone, or nothing if
    /// the cell is empty.
    pub fn star(env: Env, x: i32, y: i32) -> Option<StarInfo> {
        star::info(&env, x, y)
    }

    /// Claims the star at `(x, y)` for `pilot`, once and for good.
    pub fn claim(env: Env, pilot: Address, x: i32, y: i32) -> Result<Claim, Error> {
        star::claim(&env, pilot, x, y, None)
    }

    /// Who discovered the star at `(x, y)`, if anyone has.
    pub fn claim_of(env: Env, x: i32, y: i32) -> Option<Claim> {
        star::claim_of(&env, x, y)
    }

    /// How many stars and points a pilot has.
    pub fn pilot(env: Env, pilot: Address) -> Pilot {
        star::pilot(&env, &pilot)
    }

    /// The stars a pilot has claimed, newest first. `from` is where to start: the
    /// latest if empty, or the last one's `claim.before` for the next page.
    pub fn sky(env: Env, pilot: Address, from: Option<u64>, limit: u32) -> Vec<Discovery> {
        star::sky(&env, &pilot, from, limit)
    }

    /// How many planets of the star at `(x, y)` were in line for a claim made at
    /// `ledger`: 3 or more, or 0. Works for the past and the future alike.
    pub fn aligned(x: i32, y: i32, ledger: u32) -> u32 {
        star::aligned(x, y, ledger)
    }

    /// Dedicates a star to someone, once and for good. Only its discoverer can.
    /// Everyone can read it.
    pub fn dedicate(env: Env, pilot: Address, x: i32, y: i32, to: String) -> Result<(), Error> {
        star::dedicate(&env, pilot, x, y, to)
    }

    // --- Certificates (SEP-50) -----------------------------------------------

    pub fn name(env: Env) -> String {
        String::from_str(&env, "Yonder Certificates of Discovery")
    }

    pub fn symbol(env: Env) -> String {
        String::from_str(&env, "YONDER")
    }

    pub fn balance(env: Env, owner: Address) -> u32 {
        star::pilot(&env, &owner).stars
    }

    pub fn owner_of(env: Env, token_id: u64) -> Result<Address, Error> {
        Ok(certificate::find(&env, token_id)?.claim.pilot)
    }

    /// The token id of the star at `(x, y)`, claimed or not.
    pub fn token_id(x: i32, y: i32) -> u64 {
        certificate::id(x, y)
    }

    /// The certificate as a `data:` URI: a JSON file with its picture inside.
    pub fn token_uri(env: Env, token_id: u64) -> Result<String, Error> {
        certificate::uri(&env, token_id)
    }

    /// Always refused, like the other ways to move a certificate below.
    pub fn transfer(_from: Address, _to: Address, _token_id: u64) -> Result<(), Error> {
        Err(Error::NotTransferable)
    }

    pub fn transfer_from(
        _spender: Address,
        _from: Address,
        _to: Address,
        _token_id: u64,
    ) -> Result<(), Error> {
        Err(Error::NotTransferable)
    }

    pub fn approve(
        _approver: Address,
        _approved: Address,
        _token_id: u64,
        _live_until_ledger: u32,
    ) -> Result<(), Error> {
        Err(Error::NotTransferable)
    }

    pub fn approve_for_all(
        _owner: Address,
        _operator: Address,
        _live_until_ledger: u32,
    ) -> Result<(), Error> {
        Err(Error::NotTransferable)
    }

    pub fn get_approved(env: Env, token_id: u64) -> Result<Option<Address>, Error> {
        certificate::find(&env, token_id).map(|_| None)
    }

    pub fn is_approved_for_all(_owner: Address, _operator: Address) -> bool {
        false
    }

    // --- Hunts ---------------------------------------------------------------

    /// Opens a hunt and moves all its prizes into the contract. Returns its id.
    pub fn create_hunt(env: Env, organiser: Address, hunt: NewHunt) -> Result<u32, Error> {
        hunt::create(&env, organiser, hunt)
    }

    /// Joins a hunt. The nickname is public and stays on the chain.
    pub fn join(env: Env, hunt_id: u32, player: Address, nickname: String) -> Result<(), Error> {
        hunt::join(&env, hunt_id, player, nickname)
    }

    /// Claims the star at `(x, y)` as `player`'s home in a hunt, once. Its
    /// certificate names the hunt and the day.
    pub fn settle(env: Env, hunt_id: u32, player: Address, x: i32, y: i32) -> Result<Claim, Error> {
        hunt::settle(&env, hunt_id, player, x, y)
    }

    /// Joins the home stars of two players who met. `a` signs in advance, for
    /// `hunt_id` alone, and shows that as a code; `b` scans it, signs the whole
    /// call and sends it.
    pub fn meet(env: Env, hunt_id: u32, a: Address, b: Address) -> Result<(), Error> {
        hunt::meet(&env, hunt_id, a, b)
    }

    /// Proves that `player` found the star, and pays them. Returns their place.
    ///
    /// `signature` is made over [`Self::answer`] with the key hidden at the star.
    pub fn solve(
        env: Env,
        hunt_id: u32,
        player: Address,
        signature: BytesN<64>,
    ) -> Result<u32, Error> {
        hunt::solve(&env, hunt_id, player, signature)
    }

    /// The exact bytes `player` must sign to solve a hunt.
    pub fn answer(env: Env, hunt_id: u32, player: Address) -> Bytes {
        hunt::answer(&env, hunt_id, &player)
    }

    /// Gives everyone in a running hunt one more hint. Only the organiser can.
    pub fn hint(env: Env, hunt_id: u32, text: String) -> Result<(), Error> {
        hunt::hint(&env, hunt_id, text)
    }

    /// The hints given so far, oldest first.
    pub fn hints(env: Env, hunt_id: u32) -> Vec<Hint> {
        hunt::hints(&env, hunt_id)
    }

    /// After the end, sends the prizes nobody won back to the organiser. Anyone
    /// may call it: the money can only go one way. Returns the amount.
    pub fn refund(env: Env, hunt_id: u32) -> Result<i128, Error> {
        hunt::refund(&env, hunt_id)
    }

    /// After the end, the organiser publishes where the star was, so that anyone
    /// can check that the hunt was fair.
    pub fn reveal(env: Env, hunt_id: u32, x: i32, y: i32) -> Result<(), Error> {
        hunt::reveal(&env, hunt_id, x, y)
    }

    /// Where the organiser says the star was, once they have said it.
    pub fn revealed(env: Env, hunt_id: u32) -> Option<Place> {
        hunt::revealed(&env, hunt_id)
    }

    pub fn hunt(env: Env, hunt_id: u32) -> Option<Hunt> {
        hunt::get(&env, hunt_id)
    }

    pub fn hunt_count(env: Env) -> u32 {
        hunt::count(&env)
    }

    /// The players of a hunt in the order they joined, from number `start`.
    pub fn players(env: Env, hunt_id: u32, start: u32, limit: u32) -> Vec<Player> {
        hunt::players(&env, hunt_id, start, limit)
    }
}
