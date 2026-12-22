# Yonder on Stellar

A star hunt that gets people onto Stellar. **Work in progress** for Stellar Hacks: Full Orbit.

## What works today

- `crates/cosmos`: the universe. Every star system is computed from its coordinates with
  integer maths, so nothing is stored. It needs no allocator and no standard library, and it
  compiles for Soroban (`wasm32v1-none`).

Not built yet: the contract, the website and star hunts.

## Run the tests

You need [Rust](https://rustup.rs).

```sh
cargo test
```

## Where it comes from

Yonder began as a game for Gno.land, built before this hackathon opened on 14 December 2026.
The game idea and the design of the universe come from that version. The Rust code here is new,
written from 22 December 2026. `crates/cosmos/tests/golden.rs` checks it against values from the
original, so the stars are the same ones.
