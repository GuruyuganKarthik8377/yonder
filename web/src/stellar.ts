// The real chain: reads records straight from Stellar's ledger, and sends
// transactions signed in this browser.
import { Account, Address, Asset, BASE_FEE, Contract, Keypair, nativeToScVal, Operation, rpc, scValToNative, StrKey, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import type { Transaction } from "@stellar/stellar-sdk";
import { beaconAt, claimKey, LEDGERS_PER_DAY, readBeacons, recordKey, relight } from "yonder-kit/beacon";
import { certificateId, starOf } from "yonder-kit/galaxy";
import { approval, CODE_LIFE, invite, inviter, meetCall, permits } from "yonder-kit/meet";
import { OLD_CODE, Refusal, RETIRED, spot, USED_CODE } from "./chain.ts";
import type { Chain, Claimed, Discovery, Gathering, Hunt, Hunter, Keys, News, Pilot, Place, Receipt, Rules, Snapshot } from "./chain.ts";
import { now } from "./clock.ts";
import type { NETWORK } from "./config.ts";
import type { Told } from "./proof.ts";
import type { Signer } from "./signer.ts";

const { ScVal } = xdr;
const u32 = (n: number) => nativeToScVal(n, { type: "u32" });
const i32 = (n: number) => nativeToScVal(n, { type: "i32" });
const text = (s: string) => ScVal.scvString(s);
const who = (address: string) => new Address(address).toScVal();
const bytes = (b: Uint8Array) => ScVal.scvBytes(b);

/** Just under the largest fee a transaction can name, about 429 XLM. */
const MAX_FEE = 4_290_000_000;
/** The most ledgers Stellar looks through for one question about events. */
const EVENT_SPAN = 10_000;
/** Records per request. */
const PAGE = 200;
/** How many hunts back the map of events looks, and the most people it reads. */
const LOOK_BACK = 60, MOST_PEOPLE = 1500;
/** Stars per question about a sky: PAGE in the contract. */
const SKY_PAGE = 50;
/** The most a sky shows. */
const MOST_STARS = 500;
/** Room for about 90 more people in a hunt's crew list. */
const SPARE_BYTES = 4096;
/** In stroops; Stellar gives back what storage does not use. */
const SPARE_FEE = 200_000;
/** How often to try again when others got in first, and for how long at most. */
const TRIES = 5, LONGEST_MS = 100_000;
/** Seconds a signed call stays good for, and one that someone has to read and approve first. */
const GOOD_FOR = 60, GOOD_FOR_READING = 300;
/** What each call does, for a wallet's owner to read. */
const DOES: Record<string, string> = {
  create_hunt: "open your hunt and lock its prizes in", join: "join the hunt", claim: "claim this star", settle: "claim this star as your home", dedicate: "dedicate your star",
  hint: "give the hint", reveal: "reveal the hidden star", refund: "take back the prizes nobody won", meet: "join your two stars", share: "let your wallet sign for this account too", retire: "take over this account for good", solve: "send your answer and collect your prize",
};
/** The longest wait for one answer, and for the faucet, which makes a transaction of its own. */
const PATIENT_MS = 25_000, FAUCET_MS = 45_000;
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class Stellar implements Chain {
  readonly contract: string;
  #net: typeof NETWORK;
  #server: rpc.Server;

  constructor(net: typeof NETWORK, contract: string) {
    this.#net = net;
    this.contract = contract;
    this.#server = new rpc.Server(net.rpc, { timeout: PATIENT_MS });
  }

  // --- Reading ---

  /** Records by key, decoded, in the order asked; undefined where there is none. */
  async #records(keys: xdr.LedgerKey[]): Promise<any[]> {
    if (!keys.length) return [];
    const ask = () => this.#server.getLedgerEntries(...keys);
    // Its servers now and then fail to answer once. Asking again is free.
    const { entries } = await ask().catch(() => pause(800).then(ask));
    const found = new Map(entries.map((e) => [e.key.toXDR("base64"), e.val]));
    return keys.map((k) => {
      const entry = found.get(k.toXDR("base64"));
      return entry && scValToNative(contractValue(entry));
    });
  }

  #key = (name: string, ...rest: xdr.ScVal[]) => recordKey(this.contract, name, ...rest);

  /** The players with these seats, in order. */
  async #players(seats: { hunt: number; address: string }[]): Promise<(Hunter | null)[]> {
    const pages = Array.from({ length: Math.ceil(seats.length / PAGE) }, (_, i) => seats.slice(i * PAGE, (i + 1) * PAGE));
    const records = (await Promise.all(pages.map((page) => this.#records(page.map((s) => this.#key("Player", u32(s.hunt), who(s.address))))))).flat();
    return records.map((p) => p && {
      address: p.address, nickname: p.nickname, joinedAt: Number(p.joined_at), place: p.place, solvedAt: Number(p.solved_at),
      home: p.home == null ? null : starOf(BigInt(p.home)), settledAt: Number(p.settled_at),
      met: p.met.map((star: bigint) => starOf(BigInt(star))),
    });
  }

  async gatherings(): Promise<Gathering[]> {
    const count = (await this.#ask<number>("hunt_count")) ?? 0;
    const ids = Array.from({ length: Math.min(count, LOOK_BACK) }, (_, i) => count - 1 - i);
    const records = await this.#records([...ids.map((id) => this.#key("Hunt", u32(id))), ...ids.map((id) => this.#key("Crew", u32(id)))]);
    const found = ids.flatMap((id, i) => (records[i]?.rules.listed ? [{ hunt: toHunt(id, records[i]), crew: (records[ids.length + i] ?? []) as string[] }] : []));
    let room = MOST_PEOPLE;
    const shown = found.filter((f) => (room -= f.crew.length) >= 0);
    const players = await this.#players(shown.flatMap((f) => f.crew.map((address) => ({ hunt: f.hunt.id, address }))));
    return shown.map(({ hunt, crew }) => ({ hunt, crew: players.splice(0, crew.length).filter((p) => p !== null) }));
  }

  async snapshot(id: number): Promise<Snapshot | null> {
    const [hunt, hints, reveal, addresses = []] = await this.#records(["Hunt", "Hints", "Reveal", "Crew"].map((name) => this.#key(name, u32(id))));
    if (!hunt) return null;
    const crew = await this.#players(addresses.map((address: string) => ({ hunt: id, address })));
    return {
      hunt: toHunt(id, hunt), crew: crew.filter((p) => p !== null),
      hints: (hints ?? []).map((h: any) => ({ at: Number(h.at), text: h.text })),
      revealed: reveal ? { x: reveal.x, y: reveal.y } : null,
    };
  }

  async claimed(stars: Place[]): Promise<Set<string>> {
    const claims = await this.#records(stars.map((s) => claimKey(this.contract, s.x, s.y)));
    return new Set(stars.filter((_, i) => claims[i]).map(spot));
  }

  async discovery(star: Place): Promise<Discovery | null> {
    const { entries, latestLedger } = await this.#server.getLedgerEntries(claimKey(this.contract, star.x, star.y));
    if (!entries.length) return null;
    const c = scValToNative(contractValue(entries[0].val)), until = entries[0].liveUntilLedgerSeq;
    return { pilot: c.pilot, ledger: c.ledger, points: c.points, beacon: until ? beaconAt(until, latestLedger) : null, ...story(c) };
  }

  async sky(address: string): Promise<Claimed[]> {
    const found: Claimed[] = [];
    for (let from: xdr.ScVal = ScVal.scvVoid(); found.length < MOST_STARS; ) {
      const page = await this.#ask<any[]>("sky", who(address), from, u32(SKY_PAGE));
      if (!page) throw new Error("the contract did not list the stars");
      const beacons = await readBeacons(this.#server, this.contract, page);
      found.push(...page.map(({ x, y, claim: c }, i) => ({ x, y, ledger: c.ledger, points: c.points, beacon: beacons[i], ...story(c) })));
      const before = page.at(-1)?.claim.before;
      if (page.length < SKY_PAGE || before == null) break;
      from = nativeToScVal(BigInt(before), { type: "u64" });
    }
    return found;
  }

  async pilot(address: string): Promise<Pilot> {
    const [p] = await this.#records([recordKey(this.contract, "Pilot", who(address))]);
    return p?.stars ? { stars: p.stars, points: p.points, home: { x: p.x, y: p.y } } : { stars: 0, points: 0, home: null };
  }

  async news(days: number): Promise<News[]> {
    const { sequence } = await this.#server.getLatestLedger();
    const spans = Array.from({ length: Math.ceil((days * LEDGERS_PER_DAY) / EVENT_SPAN) }, (_, i) => sequence - (i + 1) * EVENT_SPAN);
    const filters = [{ type: "contract" as const, contractIds: [this.contract], topics: [[ScVal.scvSymbol("claimed").toXDR("base64"), "*"]] }];
    // An old span may already be forgotten; what is left is still worth showing.
    const parts = await Promise.allSettled(spans.map((startLedger) => this.#server.getEvents({ startLedger, endLedger: startLedger + EVENT_SPAN, filters, limit: 1000 })));
    if (parts[0].status === "rejected") throw parts[0].reason;
    return parts.flatMap((p) => (p.status === "fulfilled" ? p.value.events : []))
      .map((e) => ({ ...(scValToNative(e.value) as Place & { points: number }), pilot: scValToNative(e.topic[1]) as string, ledger: e.ledger }))
      .sort((a, b) => b.ledger - a.ledger);
  }

  async keys(accounts: string[]): Promise<(Keys | null)[]> {
    const pages = Array.from({ length: Math.ceil(accounts.length / PAGE) }, (_, i) => accounts.slice(i * PAGE, (i + 1) * PAGE));
    const found = new Map((await Promise.all(pages.map((page) => this.#server.getLedgerEntries(...page.map(accountKey))))).flatMap((p) => p.entries.map((e) => [e.key.toXDR("base64"), e.val] as const)));
    return accounts.map((a) => {
      const entry = found.get(accountKey(a).toXDR("base64"));
      if (entry?.type !== "account") return null;
      // The first byte of its thresholds is the weight of the key it was made with.
      return { own: entry.account.thresholds.value[0] > 0, others: entry.account.signers.flatMap((s) => (s.key.type === "signerKeyTypeEd25519" && s.weight ? [StrKey.encodeEd25519PublicKey(s.key.ed25519.value)] : [])) };
    });
  }

  /** Stellar's history service keeps this list for every key, so an account can be
   *  found by the wallet it was handed to. */
  async heldBy(key: string) {
    const answer = await fetch(`${this.#net.horizon}/accounts?signer=${key}&order=desc&limit=50`, { signal: AbortSignal.timeout(PATIENT_MS) });
    if (!answer.ok) throw new Error(`accounts: ${answer.status}`);
    const all: { id: string; signers: { key: string; weight: number }[] }[] = (await answer.json())._embedded.records;
    return all.filter((a) => a.id !== key).map((a) => {
      const live = a.signers.filter((s) => s.weight).map((s) => s.key);
      return { address: a.id, keys: { own: live.includes(a.id), others: live.filter((k) => k !== a.id) } };
    });
  }

  star = (star: Place) => this.#ask<Told>("star", i32(star.x), i32(star.y));

  async certificate(star: Place): Promise<string | null> {
    const uri = await this.#ask<string>("token_uri", nativeToScVal(certificateId(star.x, star.y), { type: "u64" }));
    return uri && JSON.parse(atob(uri.slice(uri.indexOf(",") + 1))).image;
  }

  /** The contract's answer to a question, or null if it refuses. Free, and needs
   *  no account: the call is only simulated. */
  async #ask<T>(method: string, ...args: xdr.ScVal[]): Promise<T | null> {
    const nobody = new Account("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF", "0");
    const result = await this.#server.simulateTransaction(this.#build(nobody, this.#call(method, ...args)));
    return rpc.Api.isSimulationSuccess(result) ? plainNumbers(scValToNative(result.result!.retval)) : null;
  }

  // --- Writing ---

  async fund(address: string): Promise<void> {
    const answer = await fetch(`${this.#net.friendbot}?addr=${encodeURIComponent(address)}`, { signal: AbortSignal.timeout(FAUCET_MS) });
    if (answer.ok) return;
    if (answer.status === 429) throw new Refusal(0, "Many people here are joining at once. Wait a few seconds and try again.");
    // It also refuses an account it has already filled, which is fine.
    await this.#server.getAccount(address).catch(() => {
      throw new Refusal(0, "Your account couldn't get its test money just now. Please try again.");
    });
  }

  /** The account a call is sent from. The test network is wiped now and then, and
   *  an account it has forgotten is made and filled again. */
  async #payer(address: string): Promise<Account> {
    try {
      return await this.#server.getAccount(address);
    } catch (e) {
      if (!/account not found/i.test((e as Error).message)) throw e;
      await this.fund(address);
      return this.#server.getAccount(address);
    }
  }

  // Any account on Stellar can have several keys, and its own can be retired. No
  // contract is involved, and the account keeps its address and all it holds.
  async share(owner: Signer, key: string) {
    const weigh = (ed25519PublicKey: string, weight: number) => Operation.setOptions({ signer: { ed25519PublicKey, weight } });
    const [before] = await this.keys([owner.publicKey()]); // another wallet, let in earlier and never used, goes
    return this.#sendCall(owner, [...(before?.others ?? []).filter((k) => k !== key).map((k) => weigh(k, 0)), weigh(key, 1)], DOES.share, false);
  }
  retire = (keeper: Signer) => this.#sendCall(keeper, Operation.setOptions({ masterWeight: 0 }), DOES.retire, false);

  async createHunt(organiser: Signer, r: Rules) {
    const rules = struct({
      title: text(r.title), clue: text(r.clue), lock: bytes(r.lock), token: who(Asset.native().contractId(this.#net.passphrase)),
      prize: nativeToScVal(r.prize, { type: "i128" }), places: u32(r.places), ends_at: nativeToScVal(BigInt(r.endsAt), { type: "u64" }), min_stars: u32(r.minStars), listed: ScVal.scvBool(r.listed),
    });
    const { value, ...receipt } = await this.#send(organiser, "create_hunt", who(organiser.publicKey()), rules).catch((e) => {
      // The money's own contract refuses with a number that means something else in ours.
      throw e instanceof Refusal && e.code === 10 ? new Refusal(0, "Your account doesn't hold that much test money. Offer smaller or fewer prizes.") : e;
    });
    return { ...receipt, id: value as number };
  }

  join = (player: Signer, hunt: number, nickname: string) => this.#send(player, "join", u32(hunt), who(player.publicKey()), text(nickname));
  claim = (pilot: Signer, star: Place) => this.#send(pilot, "claim", who(pilot.publicKey()), i32(star.x), i32(star.y));
  settle = (player: Signer, hunt: number, star: Place) => this.#send(player, "settle", u32(hunt), who(player.publicKey()), i32(star.x), i32(star.y));
  dedicate = (pilot: Signer, star: Place, to: string) => this.#send(pilot, "dedicate", who(pilot.publicKey()), i32(star.x), i32(star.y), text(to));
  hint = (organiser: Signer, hunt: number, hint: string) => this.#send(organiser, "hint", u32(hunt), text(hint));
  reveal = (organiser: Signer, hunt: number, star: Place) => this.#onceOver(() => this.#send(organiser, "reveal", u32(hunt), i32(star.x), i32(star.y)));
  refund = (caller: Signer, hunt: number) => this.#onceOver(() => this.#send(caller, "refund", u32(hunt)));

  /** The contract's clock moves only when a ledger closes. So for a few seconds
   *  after a hunt's time is up, the contract still says that it is running. */
  async #onceOver<T>(call: () => Promise<T>): Promise<T> {
    for (let left = 10; ; left--) {
      try {
        return await call();
      } catch (e) {
        if (!(e instanceof Refusal && e.code === 8) || !left) throw e;
        await pause(1500);
      }
    }
  }

  async invite(player: Signer, hunt: number, life = CODE_LIFE): Promise<string> {
    const { sequence } = await this.#server.getLatestLedger();
    return invite(player.publicKey(), player.approve, this.contract, hunt, sequence + life, this.#net.passphrase, player.by());
  }

  /** The code is the other person's signature. The sender's own comes with the transaction. */
  async meet(player: Signer, hunt: number, code: string): Promise<Receipt> {
    const call = meetCall(this.contract, u32(hunt), who(inviter(code)), who(player.publicKey()));
    const own = new xdr.SorobanAuthorizationEntry({ credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(), rootInvocation: permits(call) });
    const both = Operation.invokeHostFunction({ func: xdr.HostFunction.hostFunctionTypeInvokeContract(call), auth: [own, approval(code, this.contract, hunt)] });
    try {
      return await this.#sendCall(player, both, DOES.meet);
    } catch (e) {
      const why = String((e as Error)?.message ?? e);
      throw /Error\(Auth, ExistingValue\)/.test(why) ? new Refusal(0, USED_CODE) : /Error\(Auth,/.test(why) ? new Refusal(0, OLD_CODE) : e;
    }
  }

  async solve(player: Signer, hunt: number, signature: Uint8Array) {
    const { value, ...receipt } = await this.#send(player, "solve", u32(hunt), who(player.publicKey()), bytes(signature));
    return { ...receipt, place: value as number };
  }

  async relight(payer: Signer, star: Place): Promise<Receipt> {
    const watch = new Stopwatch();
    await this.#payer(payer.publicKey());
    const tx = await relight(this.#server, this.#net.passphrase, payer.publicKey(), this.contract, star, now());
    const signed = await watch.pausedFor(payer.sign(tx, "relight this star's beacon"));
    const done = await this.#deliver(signed);
    if (done?.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Refusal(0, "It wasn't relit this time. Please try again.");
    return { hash: hashOf(signed), seconds: watch.seconds(), fee: charged(done) };
  }

  about = (address: string) => `${this.#net.explorer}/${address.startsWith("C") ? "contract" : "account"}/${address}`;
  link = (receipt: Receipt) => `${this.#net.explorer}/tx/${receipt.hash}`;

  #call = (method: string, ...args: xdr.ScVal[]) => new Contract(this.contract).call(method, ...args);

  #build(source: Account, call: xdr.Operation | xdr.Operation[], goodFor = GOOD_FOR) {
    const draft = new TransactionBuilder(source, { fee: String(Number(BASE_FEE) * 100), networkPassphrase: this.#net.passphrase });
    for (const c of [call].flat()) draft.addOperation(c);
    return draft.setTimebounds(0, Math.floor(now()) + goodFor).build();
  }

  /** Runs a call against the latest ledger, so that a refusal costs nothing, and
   *  gives it the resources it needs. In a crowd the records it shares, such as a
   *  hunt's crew list, may have grown by the time it lands, so it gets some room
   *  to spare; without it, most of a room joining at once was turned away. */
  async #prepare(draft: Transaction) {
    const run = await this.#server.simulateTransaction(draft);
    if (rpc.Api.isSimulationError(run)) throw refusal(run.error);
    const { instructions, diskReadBytes, writeBytes } = run.transactionData.build().resources;
    const fee = Math.max(Number(run.minResourceFee), Math.min(MAX_FEE, Math.ceil(Number(run.minResourceFee) * 1.3) + SPARE_FEE));
    run.transactionData.setResources(Math.ceil(instructions * 1.4) + 500_000, diskReadBytes, writeBytes + SPARE_BYTES).setResourceFee(fee);
    run.minResourceFee = String(fee);
    return rpc.assembleTransaction(draft, run).build();
  }

  /** Sends a signed call and waits until it is in a ledger, or never can be. It
   *  counts once however often it is sent, so a connection that drops on the way
   *  is no failure: it is sent or asked about again. Null if Stellar let it go. */
  async #deliver(call: Transaction) {
    const until = Number(call.timeBounds!.maxTime), patience = Math.min(until, now() + GOOD_FOR) + 20;
    let there = false, dropped = false;
    while (now() < patience) {
      try {
        if (!there) {
          const { status, errorResult } = await this.#server.sendTransaction(call);
          if (errorResult?.result.type === "txInsufficientBalance") throw new Refusal(0, "This account has run out of test money.");
          if (errorResult?.result.type === "txBadAuth") throw new Refusal(0, RETIRED);
          there = status === "PENDING" || status === "DUPLICATE";
          if (!there && !dropped) return null;
        }
        const seen = await this.#server.getTransaction(hashOf(call));
        if (seen.status !== rpc.Api.GetTransactionStatus.NOT_FOUND) return seen;
        if (seen.latestLedgerCloseTime > until) return null;
      } catch (e) {
        if (e instanceof Refusal) throw e;
        dropped = true;
      }
      await pause(700);
    }
    throw new Refusal(0, "This isn't confirmed yet. Look again in a minute before you retry.");
  }

  /** Has a call done, and gives its answer. In a crowd, another call can change
   *  something between preparing and landing; then Stellar drops this one whole,
   *  so it is safe to prepare it afresh and try again. A wallet's owner is not
   *  asked twice for one tap: they hear of it, and can tap again. `contract`:
   *  whether it calls one, and so has to be run through first. */
  async #sendCall(signer: Signer, call: xdr.Operation | xdr.Operation[], what: string, contract = true): Promise<Receipt & { value: unknown }> {
    const watch = new Stopwatch();
    for (let left = TRIES; ; left--) {
      const draft = this.#build(await this.#payer(signer.publicKey()), call, signer.asks ? GOOD_FOR_READING : GOOD_FOR);
      const ready = await watch.pausedFor(signer.sign(contract ? await this.#prepare(draft) : draft, what));
      const done = await this.#deliver(ready);
      if (done?.status === rpc.Api.GetTransactionStatus.SUCCESS)
        return { hash: hashOf(ready), seconds: watch.seconds(), fee: charged(done), value: done.returnValue && scValToNative(done.returnValue) };
      if (signer.asks) throw new Refusal(0, "Something changed while your wallet was open, so nothing was done. Please try again.");
      if (left <= 1 || watch.seconds() * 1000 > LONGEST_MS) throw new Refusal(0, "Many people did this at once, so yours didn't go through. Please try again.");
      await pause(500 + Math.random() * 2500);
    }
  }
  #send = (signer: Signer, method: string, ...args: xdr.ScVal[]) => this.#sendCall(signer, this.#call(method, ...args), DOES[method]);
}

/** Times Stellar, and not a person reading what their wallet asks. */
class Stopwatch {
  #start = performance.now();
  seconds = () => (performance.now() - this.#start) / 1000;
  async pausedFor<T>(work: Promise<T>): Promise<T> {
    const from = performance.now();
    try {
      return await work;
    } finally {
      this.#start += performance.now() - from;
    }
  }
}

const accountKey = (address: string) => xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(address).xdrAccountId() }));
const hashOf = (call: Transaction) => Array.from(call.hash(), (b) => b.toString(16).padStart(2, "0")).join("");
const charged = (done: rpc.Api.GetSuccessfulTransactionResponse) => Number(done.resultXdr.feeCharged) / 1e7;

/** What a claim remembers besides who and where. */
const story = (c: any) => ({ dedicatedTo: c.dedicated_to ?? null, at: Number(c.at), hunt: c.hunt ?? null, event: c.event ?? null }) as Pick<Discovery, "dedicatedTo" | "at" | "hunt" | "event">;

/** Finds the contract's error number in whatever the network said. */
function refusal(error: unknown): unknown {
  const code = String((error as Error)?.message ?? error).match(/Error\(Contract, #(\d+)\)/)?.[1];
  return code ? new Refusal(Number(code)) : error;
}

/** A contract struct: a map whose keys are symbols in alphabetical order. */
const struct = (fields: Record<string, xdr.ScVal>) =>
  ScVal.scvMap(Object.keys(fields).sort().map((k) => new xdr.ScMapEntry({ key: ScVal.scvSymbol(k), val: fields[k] })));

/** The contract's 64-bit numbers, all small enough, as ordinary ones. */
const plainNumbers = (v: any): any =>
  typeof v === "bigint" ? Number(v) : Array.isArray(v) ? v.map(plainNumbers) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plainNumbers(x)])) : v;

function contractValue(entry: xdr.LedgerEntryData): xdr.ScVal {
  if (entry.type !== "contractData") throw new Error(`not a contract record: ${entry.type}`);
  return entry.contractData.val;
}

function toHunt(id: number, h: any): Hunt {
  const r = h.rules;
  return {
    id, organiser: h.organiser, startedAt: Number(h.started_at), players: h.players, finders: h.finders, refunded: h.refunded,
    title: r.title, clue: r.clue, lock: new Uint8Array(r.lock), prize: BigInt(r.prize), places: r.places, endsAt: Number(r.ends_at), minStars: r.min_stars, listed: r.listed,
  };
}
