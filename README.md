# Yonder on Stellar

**Ten minutes. One room. Everyone's first Stellar transaction.**

Yonder is the opening of a beginners' Stellar workshop, for the people who run them at colleges and
clubs. A room full of newcomers needs to do something real before the talk begins, and setting up
wallets can use up that time. Here nobody has to install a wallet or buy anything, and those who
already have one can play with it.

1. **The host hides a prize** at one star in a galaxy of 640 billion, and names the event.
2. **Everyone scans a code** on the big screen, joins, and claims a star of their own. Their
   certificate carries the event's name and the date.
3. **They meet.** One person shows a code, another scans it, and a line joins their two stars. In a
   hunt with a shared clue, that is the only quick way to solve it: each phone holds one piece.
4. **They race to work out the clue.** The contract pays each finder at once.
5. **They learn what they just did.** A few short questions, each answered with the player's own
   transaction.
6. **The host keeps a report** that anyone can check, and the event keeps its place on a map of
   every event, as the constellation its people made: who met whom.
7. **They keep their account.** Afterwards a player can hand it to their own wallet. Its address,
   star and prize stay as they are, and only the key changes.

**[Open Yonder](https://guruyugankarthik8377.github.io/yonder/)** on a phone or a computer.

To look around first:

- [Why Stellar](https://guruyugankarthik8377.github.io/yonder/#why): the five parts of Yonder that rest on how Stellar works, with
  transactions to look at.
- [The map of events](https://guruyugankarthik8377.github.io/yonder/#/events) gains a constellation with every event.
- [An event's report](https://guruyugankarthik8377.github.io/yonder/#/report/0), from a test that our scripted accounts
  played.

Made for Stellar Hacks: Full Orbit. The contract is on Stellar's test network, at
[CCMXZ53NGYDMTFLXLJTTGOUI4MQB74A32IK6K5CEGQLCB3RFJ4JJCF4H](https://stellar.expert/explorer/testnet/contract/CCMXZ53NGYDMTFLXLJTTGOUI4MQB74A32IK6K5CEGQLCB3RFJ4JJCF4H),
[deployed](https://stellar.expert/explorer/testnet/tx/eb88e87fdb6aacbf5944b8891ca61cb2feddb67a0d6edc47a8126884f448f923) on 25 December 2026. Before that we tested
[a copy](https://stellar.expert/explorer/testnet/contract/CCVAC4SUS2DHWCJ5OJVALCGOKZTKHFBYAO6EJDKECN45DLBMQVV555E3)
with exactly the same code, and the tests of 23 and 24 December described below were played on it.

## Why Stellar

Flying the lander and playing the Daily Star don't need a blockchain, and we don't pretend they do.
The event does. Its whole purpose is a newcomer's first real transactions, and each part of it rests
on something that an ordinary game's server could not offer:

| In the room | On a game's own server | On Stellar |
|---|---|---|
| **The prize** | You trust the host to pay | The contract holds it before anyone joins, and pays whoever proves they found the star, at once. The host can't refuse or take it back early ([how](#how-a-hidden-star-stays-hidden)) |
| **Meeting someone** | A row that the server's owner can write or delete | Two signatures, checked by Stellar. Nobody can add a meeting that both did not sign ([how](#how-two-people-meet)) |
| **The host's report** | The host's word | Anyone can read the same records and get the same numbers |
| **What you take home** | An account that lasts as long as the game's server | An account that is yours. You can hand it to your own wallet, and it doesn't depend on our site ([how](#keeping-a-guest-account)) |

And it uses what Stellar in particular is good at:

- **Accounts can change their keys.** That is what lets a guest start in seconds with no wallet, and
  still keep everything later. The certificates can never be moved, so without this they would be
  stuck with a key in one browser.
- **Permission can be signed ahead of time.** A meeting code *is* a Stellar authorization entry,
  small enough for a QR code, so two phones need no server between them.
- **A ledger closes about every five seconds, for a small fraction of an XLM.** A room full of people
  can wait for that, and a host can pay for it. Planets move one day with every ledger.
- **Records have a lifetime that anyone can renew.** That is the light of a claimed star's beacon.

## What works today

- **The universe** (`crates/cosmos`). Every star system is computed from its coordinates with
  integer maths, so nothing is stored.
- **The contract** (`contracts/yonder`), on Stellar's test network:
  - **Claim a star.** The first to claim it is its discoverer for good. `star(x, y)` works out
    any star on the spot, so anyone can check the galaxy against the chain.
  - **Star hunts.** An organiser locks prizes in the contract and shares a clue. Each finder is
    paid at once, and after the end the unwon prizes go back to the organiser. A hunt
    can be open to everyone, or only to players who already hold certificates.
  - **Stars claimed at an event.** Each player settles one home star in a hunt, and the claim keeps
    the event's name and the date. The host cannot change them later.
  - **Meetings.** Two players in a hunt can join their home stars, and both have to sign. One signs
    ahead of time, for one meeting in this hunt within a few minutes. The other adds a signature and
    sends the transaction. [How that works](#how-two-people-meet).
  - **Certificates of discovery.** Every claim is also a non-fungible token
    ([SEP-50](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0050.md)) that
    cannot be sold or moved. The contract draws the picture itself, so no image is hosted anywhere:
    the star in its own colour, and each planet in the direction it really stood when the star was
    claimed. It says "Discovered at", with the event and the day. The corners of the frame reach further the rarer the star is, from Common to Legendary,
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
  - **Meet someone**, in a hunt. Show your code or scan theirs, and the line grows between your
    stars on both phones and on the big screen. The page names the person whose star is nearest
    yours, to give you somebody to look for.
  - **A shared clue**, if the host turns it on. Each player starts with one piece, and two people who
    meet see each other's. The page names somebody who holds a piece you need, and the big screen
    says who has the whole clue. [How that works](#how-a-clue-is-shared).
  - **The Daily Star.** One hidden star a day, the same for everybody, and six jumps to find it.
    Every star you reach says whether the hidden one is hotter or cooler, has more worlds or fewer,
    and how near it is. Share the result without giving the star away. Stellar's clock decides
    which day it is, and the first to claim the day's star is its discoverer for good. Missing a
    day costs nothing.
  - **Host.** Write the clue by ticking facts, with a count of how many stars fit it, so that it is
    neither too easy nor hopeless. Send hints while the hunt runs.
  - **What did you just do?** After the hunt, a few guesses about accounts, transactions, contracts
    and tokens. Every answer points at what the player did minutes ago: how long it took, what it
    cost, and a link to see it on Stellar. It ends at Stellar's own guides for builders.
  - **The event's report.** One link for a host to send to a club, college or sponsor: how many
    accounts joined, claimed, met and won, how fast, what was paid, and everyone's star. The page reads
    it all from Stellar, so nobody can edit it. It counts accounts, not people.
  - **The map of events.** Every event becomes a constellation, in the true shape of the stars its
    people claimed, with bright lines between those who met. Only the space between events is drawn in. A host can choose to stay off it.
  - **The big screen** shows ships arriving, stars claimed and prizes won as they happen. At the
    end it flies the room to the hidden star, then draws everyone's stars as one constellation.
    Bright lines join people who met, and faint ones reach the rest. Anyone can save it as a poster.

| | |
|---|---|
| ![The big screen during a hunt](docs/screens/big-screen.jpg) | ![The constellation at the end](docs/screens/constellation.jpg) |
| The big screen during a hunt with a shared clue | The end: bright lines join people who met |
| ![The organiser's page, over the star being hidden](docs/screens/organise.jpg) | ![Ask the chain](docs/screens/ask-the-chain.jpg) |
| Hiding a star | Ask the chain: 77 values, worked out twice |
| ![The map of events](docs/screens/events.jpg) | ![An event's report](docs/screens/report.jpg) |
| The map of events | An event's report |
| ![Arriving at a star](docs/screens/arrival.jpg) | |
| Arriving at a star | |

| <img src="docs/screens/claim.jpg" width="300" alt="A star claimed on a phone"> | <img src="docs/screens/win.jpg" width="300" alt="A prize won on a phone"> |
| --- | --- |
| A star claimed: its beacon fires only once Stellar has saved it | A hidden star found, and the prize paid |
| <img src="docs/screens/meet.jpg" width="300" alt="A code to show someone you meet"> | <img src="docs/screens/met.jpg" width="300" alt="Two stars joined by a line"> |
| Meet someone: show a code, or scan theirs | Both signed: a line joins the two stars, and each sees the other's piece of the clue |
| <img src="docs/screens/lesson.jpg" width="300" alt="A question about the player's own transaction"> | <img src="docs/screens/my-star.jpg" width="300" alt="A star claimed at an event"> |
| What did you just do? Answered with their own transaction | A star of your own, and the event it was claimed at |
| <img src="docs/screens/daily-sky.jpg" width="300" alt="The Daily Star after one jump"> | <img src="docs/screens/daily-signal.jpg" width="300" alt="What a jump tells you"> |
| The Daily Star after one jump: it is between the two circles | What a jump tells you |

![A pilot's sky: seven claimed stars joined in order](docs/screens/my-sky.jpg)

The names and events in these pictures are tests we made ourselves, not real players.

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
prizes. Anyone can host an event, and the contract does not judge names beyond allowing only plain
letters, digits and punctuation.

## How two people meet

There is no server to introduce them, so the code on the first phone has to carry a signature.

1. The first player's browser signs one permission: *meet someone, in this hunt, before this
   ledger*. The QR code holds it, in 108 bytes (140 for an account that a wallet took in). It lasts
   about two minutes, and the page makes a new one every minute. (With a wallet it lasts five, since
   its owner signs each one.)
2. The second player's browser checks it, rebuilds Stellar's
   [authorization entry](https://developers.stellar.org/docs/build/guides/transactions/signing-soroban-invocations)
   around it, and sends one transaction signed by its own player.
3. Stellar checks both signatures, and refuses a permission that was used before. The contract
   checks that both are in the hunt, have a home star and have not met already. Then it writes the
   meeting to both players' records.

What this does not prove: that they were in the same room. Someone could photograph a code and send
it to a friend while it lasts. No prize depends on meeting people, so there is little to gain by it.

Signing that two people met is not a new idea: [AToM](https://github.com/SuperhackATOM/AToM) did it
on another chain. Here the meetings become the event's picture.

## How a clue is shared

This needs nothing new in the contract. The hunt's clue is written as separate facts. The order
people joined in decides who holds which, so the first few always hold different ones. Every phone
reads the same list of players and meetings from Stellar, so they all agree on who has seen what.

- **Nobody gets stuck.** From a little before half time, the pieces open to everyone one by one. The
  one that the fewest people hold goes first, and all are open with a fifth of the time left.
- **The pieces are not secret.** The whole clue is in the hunt's public record. Someone who looks it
  up there sees what every player sees in an ordinary hunt.

Swapping pieces to get strangers talking is an old icebreaker, and there are other hunts on Stellar,
such as [Hunty](https://github.com/JoyAdah/hunty). We found none where meeting people, signed by both,
is what opens the clue.

## The Daily Star is for fun

A day's star follows from the date alone, so it needs no server, and anyone who reads the code can
work it out. That is why it has no prize. Which days you have played is kept only in your browser.
We had simulated players try 150 days: tapping any star that is still lit won about three days in
four, and careful play about six in seven.

## How to run

The quickest way is the live site: **[open Yonder](https://guruyugankarthik8377.github.io/yonder/)**.

To run it yourself you need [Node](https://nodejs.org) 24 or newer. In a copy of this repository:

```sh
npm ci --ignore-scripts
npm run dev
```

Then open <http://localhost:5173>. There are no keys or environment variables to set: it plays on the
contract that is already on Stellar's test network, and makes you a free guest account when you claim
your first star.

### Run the tests

The website's tests need only Node. The contract's need [Rust](https://rustup.rs) 1.91 or newer.

```sh
npm test
cargo test
```

### Go further

Add `?rehearsal` before the `#` to try every screen without a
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

On 23 December 2026, 40 test accounts on one connection joined, claimed, met and won, each step all at the same
time. Every one succeeded. Half had joined within 8 seconds, claimed within 5, met within 10 and won
within 5, and the slowest step took 15. The day before, 60 joined, claimed and won on an earlier copy
of the contract. These were scripted accounts, not people.

## What it costs

Nearly all of a transaction's cost is rent for storing its records, paid up front. On 22 December
2026 the test network's rent was thousands of times the public network's, because it held more data
than its target. That day a join cost 80 test XLM, a claim 77 and opening a hunt 140, out of the
10,000 a guest is given. A day later a join cost 0.04, a claim 0.05, opening a hunt 0.06 and a meeting 0.004. On the public network a join or a claim should cost well under 1 XLM. That is
worked out from the network's settings, not measured.

## Your account: a guest or a wallet

**A guest** needs nothing. The first claim makes an account on the test network, whose key stays in
the browser. *Use it on another device* shows the key as a code to scan. It travels in the
part of a link that browsers never send to a server, and the page takes it out of the address bar
as it opens. The code is the whole account, so this is for test money only.

**A wallet** can do everything a guest can: claim, dedicate, join, meet, win, and open a hunt with
prizes from its own balance. Yonder works with [Varial](https://varialwallet.com), the extension
that was called Freighter, on a computer. The key never leaves it. A band on the page says in plain
words what the wallet is asking for, with a way out if its window is lost.

- `web/src/signer.ts` is what both have in common: sign a transaction, or sign a permission. Nothing
  else in the site knows which of the two is playing.
- `web/src/wallet.ts` checks the network and the account before it asks, so that nobody approves
  something that could not work. It sends only the very transaction it asked for, and only if the
  connected account signed it.
- A meeting code is an authorization entry, not a transaction. A guest's browser signs a new one
  every minute. A wallet's owner would tire of that, so they sign one when they want to meet
  someone, and it lasts five minutes.
- A wallet's owner is never asked twice for one tap. If something changed on Stellar while they were
  reading, the page says so and lets them try again.

It has been used with the real extension on the test network, on 24 December 2026, by one of this
project's makers. Their wallet [claimed a star](https://stellar.expert/explorer/testnet/tx/97cb68be2ba64fc6b177f9b972e4a341b38e6fcb916a99b1c88f68adfbde8eb8),
[opened a hunt](https://stellar.expert/explorer/testnet/tx/63fffa966c70380a6c85c8016d776d197c992c4637ea445fcdcfa7fe7beb3ad6) with
its own test money as the prizes, [joined it](https://stellar.expert/explorer/testnet/tx/c83eef270683032fe46dfe9a2457dedd4704007c140b5ca6ac04c74dd7bb3b60),
[claimed a home star](https://stellar.expert/explorer/testnet/tx/de6556b7b42e5f8a79058f0b9621c95f50accdc69d3c2f9dc63b2faf7c4ed8f0), signed a
code that [a scripted test account used to meet it](https://stellar.expert/explorer/testnet/tx/a921c82687da762969334c8baff8de069d1894b669997c71bbe8294874a7e782),
[won](https://stellar.expert/explorer/testnet/tx/e5af971bb42b6423b7ac58e0d995e60e3f808b862d7541328a62ee18c372669b), and when time
was up [revealed the star](https://stellar.expert/explorer/testnet/tx/4366dc903fd4aba9a0cf4018ad7783579020961a2960785f19e5b3ac3e04f187) and
[took back the prizes nobody won](https://stellar.expert/explorer/testnet/tx/ec153e5f22823510f61b56696051a424021b99ca95416712919f1db17415a59e).
This was a test, not a real event. `web/test/wallet.test.ts` covers refusals, wrong accounts and wrong networks
with a stand-in. Phones can't have the extension, so there everyone starts as a guest.

### Keeping a guest account

A guest's key lives in one browser, and is gone if that browser's data is. So a player can hand the
account to a wallet, in two transactions that use no contract at all:

1. The guest's key lets the wallet's key sign for the account too.
2. The wallet's key retires the guest's.

**Nobody can be locked out by a mistake.** The wallet signs the second step itself. If it turns out
that it can't sign for this account, the guest's key still works.

**A phone needs no server for this either.** The computer with the wallet shows a code that holds only
the wallet's address. The phone does the first step. The computer then finds the account by asking
Stellar which accounts its wallet can sign for, and does the second.

The host's report counts who kept their account, by reading each account's keys. For someone who runs
workshops, that is a number to show afterwards that nobody has to take on trust.

On 24 December 2026 a scripted test account on the test network
[claimed a star at an event](https://stellar.expert/explorer/testnet/tx/6fe7967e4ded5d31ee5f525e292104724fdb212d2e69e310b375d7fe82f240b3),
[let a second key in](https://stellar.expert/explorer/testnet/tx/35f4fd2d8a1d9ef152092e2f58899fda2561f0efefdb2b34b99d0f49b40adb24),
[had its own retired by it](https://stellar.expert/explorer/testnet/tx/14058d7f7b247f3900983c3f6ad6b72555a852163517f235ee6baa48737dc5d2), and
then, with the new key, [dedicated the same star](https://stellar.expert/explorer/testnet/tx/78fa764d1c5dc23023f53da343ba521e0467cf531be2df1bd2f3fecfc26c76bb)
and [met somebody](https://stellar.expert/explorer/testnet/tx/f91fff9ea7fd00118c113bcd564cd1ea5ee33cbe9e7a48354924cc8ad3eb1e9e). Each change of
keys cost 0.00001 XLM. `web/test/live.ts` does this every time it runs, and checks that the old key
is refused.

The same day one of this project's makers did it with a real iPhone and the real extension. The phone
had won a test hunt as a guest. It [let the wallet in](https://stellar.expert/explorer/testnet/tx/b08755a98d5df9a3ee716724351ebb65770aa7ab6b1eb744949884655820ae1e),
and 15 seconds later the wallet on the computer [took over](https://stellar.expert/explorer/testnet/tx/9104b67e2f36fcb4bec11ba43ec3772f66cafa4d4cf2894d445f7681dfb00846).

What to know:

- The wallet's own window lists the account it was made with, not the one it took in. To play as that
  one, connect the wallet in Yonder.
- "Kept" in the report means that an account's first key was retired in favour of another. It can't
  show that the other belongs to a wallet, or to a different person.

## Upkeep

A claim's record starts with 45 days of life on the test network (120 on the public one). Its
beacon dims as they run out, and anyone can relight it. An archived record is not lost: it can be
restored. An event's records last as long, and after that its report and its place on the map are
gone until somebody restores them. Each certificate carries its own copy of the event's name.

The contract itself must be renewed too, after 7 days on the test network. Players never pay for
that; whoever runs the contract does, with `stellar contract extend`. Ours is paid for until about
23 February 2027, and anyone can extend it further.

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

MIT, see [LICENSE](LICENSE). The music and the voices have their own terms, listed in [CREDITS.md](CREDITS.md).
