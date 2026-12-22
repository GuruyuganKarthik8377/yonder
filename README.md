# Yonder on Stellar

A star hunt that gets people onto Stellar. **Work in progress** for Stellar Hacks: Full Orbit.

## What works today

- **The universe** (`crates/cosmos`). Every star system is computed from its coordinates with
  integer maths, so nothing is stored.
- **The contract** (`contracts/yonder`). Tested, not deployed yet:
  - **Claim a star.** The first to claim it is its discoverer for good. `star(x, y)` works out
    any star on the spot, so anyone can check the galaxy against the chain.
  - **Star hunts.** An organiser locks prizes in the contract and shares a clue. Each finder is
    paid at once, and after the end the unwon prizes go back to the organiser.
  - **Certificates of discovery.** Every claim is also a non-fungible token
    ([SEP-50](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0050.md)) that
    cannot be sold or moved. The contract draws the picture from the star's own colours and
    planets, so no image is hosted anywhere.

![A sample certificate, drawn by the contract](docs/certificate.svg)

There is no owner and no admin key. Not built yet: the website.

## How a hidden star stays hidden

Everything on a blockchain is public, so the contract never stores the star's coordinates.

1. The organiser's browser turns the coordinates into a signing key, and the hunt stores only
   the public half: the *lock*.
2. At the right star, the finder's browser works out the same key and signs the finder's own
   address with it.
3. The contract checks that signature. Someone who copies it gains nothing, because it is good
   for one player in one hunt.

What this does not stop: a finder telling a friend, one person playing with several accounts,
an organiser winning their own hunt, or an organiser setting a lock that no star opens (the
prizes then go back to them at the end). Use small prizes.

## Run the tests

You need [Rust](https://rustup.rs) 1.91 or newer.

```sh
cargo test
```

To build the contract and see what each call costs, you also need the
[Stellar CLI](https://developers.stellar.org/docs/tools/cli):

```sh
stellar contract build
cargo test -p yonder cost_of -- --ignored --nocapture
```

Calls use under 1% of Stellar's limit on instructions, and drawing a certificate under 4%.

## Upkeep

Stellar archives contracts that are not renewed. Players never pay for this; whoever runs the
contract renews it with `stellar contract extend`.

## Where it comes from

Yonder began as a game for Gno.land, built before this hackathon opened on 14 December 2026.
The game idea and the design of the universe come from that version. The Rust code here is new,
written from 22 December 2026, and star hunts are a new idea made for Stellar. `crates/cosmos/tests/golden.rs` checks it against values from the
original, so the stars are the same ones.

## Licence

MIT, see [LICENSE](LICENSE).
