# Yonder on Stellar

**Ten minutes. One room. Everyone's first Stellar transaction.**

An organiser hides a prize at one star in a galaxy of 640 billion. Guests scan a code on the big
screen, claim a star of their own, work out the clue and race to find the hidden one. The contract
pays each finder at once. At the end, everyone's stars join into the group's own constellation.

It is for clubs, workshops and hackathons that want newcomers to make a first Stellar transaction,
with no wallet to install and nothing to buy.

**Work in progress** for Stellar Hacks: Full Orbit. A test copy of the
contract is on Stellar's test network
([CBNJZCJA...](https://stellar.expert/explorer/testnet/contract/CBNJZCJAME7LUHRTBALPU3DFDP5BBCRAEOQBJUZ2WALJPTQQFPMWR7VL)),
and the site plays whole hunts on it. The final copy is not deployed yet.

## What works today

- **The universe** (`crates/cosmos`). Every star system is computed from its coordinates with
  integer maths, so nothing is stored.
- **The contract** (`contracts/yonder`). Deployed as a test copy:
  - **Claim a star.** The first to claim it is its discoverer for good. `star(x, y)` works out
    any star on the spot, so anyone can check the galaxy against the chain.
  - **Star hunts.** An organiser locks prizes in the contract and shares a clue. Each finder is
    paid at once, and after the end the unwon prizes go back to the organiser. A hunt
    can be open to everyone, or only to players who already hold certificates.
  - **Certificates of discovery.** Every claim is also a non-fungible token
    ([SEP-50](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0050.md)) that
    cannot be sold or moved. The contract draws the picture from the star's own colours and
    planets, so no image is hosted anywhere. Its frame shows how rare the star is, from Common to
    Legendary: about 1 star in 100,000.

![A sample certificate, drawn by the contract](docs/certificate.svg)

- **The website's half** (`kit`), for a page to build on:
  - **One galaxy, two places.** `galaxy.wasm` is the same Rust crate the contract runs, in 9 KB,
    so the page and the chain cannot disagree about a star.
  - **Beacons.** A claimed star shines as brightly as its record on Stellar has life left. The
    number is Stellar's own. Anyone can relight any star, because Stellar lets anyone renew any
    record.

- **The website** (`web`), made for phones and one big screen:
  - **Players** join as guests, claim a home star, and filter the sky until the stars that fit the
    clue light up.
  - **Organisers** write the clue by ticking facts, and see how many stars fit it, so that it is
    neither too easy nor hopeless. They can send hints while the hunt runs.
  - **The big screen** shows ships arriving, stars claimed and prizes won as they happen, then the
    constellation, which anyone can save as a poster.

There is no owner and no admin key.

## How a hidden star stays hidden

Everything on a blockchain is public, so the contract never stores the star's coordinates.

1. The organiser's browser turns the coordinates into a signing key, and the hunt stores only
   the public half: the *lock*.
2. At the right star, the finder's browser works out the same key and signs the finder's own
   address with it.
3. The contract checks that signature. Someone who copies it gains nothing, because it is good
   for one player in one hunt.

4. After the end, the organiser reveals the star. Anyone's browser can check that it opens the
   lock, so everyone can see that the hunt was fair.

Turning coordinates into a key is slow on purpose, about a tenth of a second for each guess, so
nobody can try the whole galaxy. A hunt plays in one patch of about 14,500 stars, though, and a
script could try all of those in under half an hour.

What this does not stop: a finder telling a friend, one person playing with several accounts,
an organiser winning their own hunt, or an organiser setting a lock that no star opens (the
prizes then go back to them at the end, and the missing or false reveal shows it). Use small
prizes.

## Run the tests

You need [Rust](https://rustup.rs) 1.91 or newer.

```sh
cargo test
```

For the website you need [Node](https://nodejs.org) 24 or newer:

```sh
npm ci --ignore-scripts
npm test
npm run dev
```

Then open <http://localhost:5173>. Add `?rehearsal` before the `#` to try every screen without a
network: `http://localhost:5173/?rehearsal#/organise`. Rehearsal is for development only and is
not part of the built site.

`tools/galaxy.sh` rebuilds `kit/galaxy.wasm` after a change to `crates/cosmos`.

To build the contract and see what each call costs, you also need the
[Stellar CLI](https://developers.stellar.org/docs/tools/cli):

```sh
stellar contract build
cargo test -p yonder cost_of -- --ignored --nocapture
```

Calls that change something use under 1% of Stellar's limit on instructions, and drawing a certificate under 4%.

To play a real hunt on the test network, or send in a crowd:

```sh
cd web
VITE_CONTRACT=C... node test/live.ts
VITE_CONTRACT=C... node test/crowd.ts 60
```

On 22 December 2026, 60 test accounts on one connection joined, claimed and won at the same time.
Every one succeeded: joining took 7 seconds for most and 13 for the slowest. These were scripted
accounts, not people.

## What it costs

Nearly all of a transaction's cost is rent for storing its records. On 22 December 2026 the test
network held more data than its target, which multiplies rent: joining cost about 200 test XLM and
claiming about 190, out of the 10,000 a guest is given. The rent rate on the public network was
about 2,800 times lower that day, which would put each at around 0.1 to 0.2 XLM. That is worked
out from the network's settings, not measured.

## Upkeep

Stellar archives contracts that are not renewed, after 7 days on the test network and 120 days on
the public one. Players never pay for this; whoever runs the contract renews it with
`stellar contract extend`.

## Where it comes from

Yonder began as a game for Gno.land, built before this hackathon opened on 14 December 2026.
The game idea and the design of the universe come from that version. The Rust code here is new,
written from 22 December 2026, and star hunts are a new idea made for Stellar. `crates/cosmos/tests/golden.rs` checks it against values from the
original, so the stars are the same ones.

## Licence

MIT, see [LICENSE](LICENSE).
