# Yonder on Stellar

**Ten minutes. One room. Everyone's first Stellar transaction.**

An organiser hides a prize at one star in a galaxy of 640 billion. Guests scan a code on the big
screen, claim a star of their own, work out the clue and race to find the hidden one. The contract
pays each finder at once. At the end, everyone's stars join into the group's own constellation.

It is for clubs, workshops and hackathons that want newcomers to make a first Stellar transaction,
with no wallet to install and nothing to buy.

**Work in progress** for Stellar Hacks: Full Orbit. A test copy of the
contract is on Stellar's test network
([CA4MS7QI...](https://stellar.expert/explorer/testnet/contract/CA4MS7QIUS24FAAB3KL2OAKJROOUGYOT74XPKUDS3CAUUUMWAAGI524D)),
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
    cannot be sold or moved. The contract draws the picture itself, so no image is hosted anywhere:
    the star in its own colour, and each planet in the direction it really stood when the star was
    claimed. The corners of the frame reach further the rarer the star is, from Common to Legendary,
    about 1 star in 100,000. The website adds only its typeface.
  - **Alignments.** Planets move one day with every ledger. Claim a star within a minute of three or
    more of its planets lining up, and the certificate is marked for good. The contract works the
    orbits out from the ledger the claim landed in, so nobody can ask for the mark.
  - **Dedications.** A discoverer can dedicate a star to someone, once. The words go on the
    certificate and cannot be changed.
  - **A pilot's sky.** Each claim names the one before it, so `sky(pilot)` lists all their stars
    without storing a list.

![A sample certificate, drawn by the contract](docs/certificate.svg)

- **The website's half** (`kit`), for a page to build on:
  - **One galaxy, two places.** `galaxy.wasm` is the same Rust crate the contract runs, in 11 KB,
    so the page and the chain cannot disagree about a star.
  - **Beacons.** A claimed star shines as brightly as its record on Stellar has life left. The
    number is Stellar's own. Anyone can relight any star, because Stellar lets anyone renew any
    record.

- **The website** (`web`), a 3D world that runs in the browser:
  - **Explore.** Fly from a sunrise to a star, visit its planets, dock a lander at a ring station.
    Claim the star and the contract's certificate appears on the spot. *Ask the chain* has the
    contract work out the same star, and compares every value with the browser's.
  - **Stellar's own sky.** Every shooting star is a real transaction on Stellar, seconds after it
    was made. A long golden one is somebody claiming a star in Yonder. The page asks how many each
    new ledger held, and spreads them over the seconds until it asks again.
  - **Catch an alignment.** A list of what lines up soon nearby, counted down in Stellar ledgers. At
    the star, a golden line joins the planets while the moment lasts.
  - **Your sky.** Every star you have claimed, joined in the order you claimed them, on a page
    anyone can visit. The directions between stars are true. The distances are not: far ones are
    drawn in, so that a star next door and one across the galaxy fit in one picture.
  - **Hunt**, on a phone. Join with a nickname, claim a home star, then match the clue until only
    the stars that fit are lit. Fly from one to the next and search until one opens.
  - **The Daily Star.** One hidden star a day, the same for everybody, and six jumps to find it.
    Every star you reach says whether the hidden one is hotter or cooler, has more worlds or fewer,
    and how near it is. Share the result without giving the star away. Stellar's clock decides
    which day it is, and the first to claim the day's star is its discoverer for good. Missing a
    day costs nothing.
  - **Host.** Write the clue by ticking facts, with a count of how many stars fit it, so that it is
    neither too easy nor hopeless. Send hints while the hunt runs.
  - **The big screen** shows ships arriving, stars claimed and prizes won as they happen. At the
    end it flies the room to the hidden star, then draws everyone's stars as one constellation,
    which anyone can save as a poster.

| | |
|---|---|
| ![The big screen during a hunt](docs/screens/big-screen.jpg) | ![The constellation at the end](docs/screens/constellation.jpg) |
| The big screen during a hunt | The end: everyone's stars, joined |
| ![The organiser's page, over the star being hidden](docs/screens/organise.jpg) | ![Ask the chain](docs/screens/ask-the-chain.jpg) |
| Hiding a star | Ask the chain: 77 values, worked out twice |
| ![Arriving at a star](docs/screens/arrival.jpg) | |
| Arriving at a star | |

| <img src="docs/screens/claim.jpg" width="300" alt="A star claimed on a phone"> | <img src="docs/screens/win.jpg" width="300" alt="A prize won on a phone"> |
| --- | --- |
| A star claimed: its beacon fires only once Stellar has saved it | A hidden star found, and the prize paid |
| <img src="docs/screens/daily-sky.jpg" width="300" alt="The Daily Star after one jump"> | <img src="docs/screens/daily-signal.jpg" width="300" alt="What a jump tells you"> |
| The Daily Star after one jump: it is between the two circles | What a jump tells you |

![A pilot's sky: seven claimed stars joined in order](docs/screens/my-sky.jpg)

The names in these pictures are test accounts we made, not real players.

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

## The Daily Star is for fun

A day's star follows from the date alone, so it needs no server, and anyone who reads the code can
work it out. That is why it has no prize. Which days you have played is kept only in your browser.
We had simulated players try 150 days: tapping any star that is still lit won about three days in
four, and careful play about six in seven.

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

Calls that change something use under 1% of Stellar's limit on instructions, and drawing a certificate under 7%.

To play a real hunt on the test network, or send in a crowd:

```sh
cd web
VITE_CONTRACT=C... node test/live.ts
VITE_CONTRACT=C... node test/crowd.ts 60
```

On 22 December 2026, 60 test accounts on one connection joined, claimed and won at the same time.
Every one succeeded, most of them in about 5 seconds a step and the slowest in 11. These were
scripted accounts, not people.

## What it costs

Nearly all of a transaction's cost is rent for storing its records, paid up front. On 22 December
2026 the test network's rent was thousands of times the public network's, because it held more data
than its target. That day a join cost 80 test XLM, a claim 77 and opening a hunt 140, out of the
10,000 a guest is given. A day later a join, a claim and opening a hunt each cost under 0.1. On the public network a join or a claim should cost well under 1 XLM. That is
worked out from the network's settings, not measured.

## Your account

A player needs no wallet. The first claim makes a guest account on the test network, whose key
stays in the browser. *Use it on another device* shows the key as a code to scan. It travels in the
part of a link that browsers never send to a server, and the page takes it out of the address bar
as it opens. The code is the whole account, so this is for test money only.

## Upkeep

A claim's record starts with 45 days of life on the test network (120 on the public one). Its
beacon dims as they run out, and anyone can relight it. An archived record is not lost: it can be
restored. The contract itself must be renewed too, after 7 days on the test network. Players never
pay for that; whoever runs the contract does, with `stellar contract extend`.

## Where it comes from

Yonder began as a game for Gno.land, and this hackathon opened on 14 December 2026.

- **From before.** The game idea, the design of the universe, and the 3D world of the website: the
  title, flight, planets, lander, ring station, narration and look. Harihara Srinivas T made that 3D
  world for the Gno version, from 9 December 2026, and it is used here with permission.
- **New for Stellar**, from 22 December 2026: all the Rust code, the contract, certificates,
  beacons, star hunts and their pages, the star sea they are played in, and everything in the site
  that talks to a blockchain.

`crates/cosmos/tests/golden.rs` checks the Rust universe against values from the original, so the
stars are the same ones. [CREDITS.md](CREDITS.md) lists what others made, including the voices.

## Licence

MIT, see [LICENSE](LICENSE).
