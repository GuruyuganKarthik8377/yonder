// The real chain: reads records straight from Stellar's ledger, and sends
// transactions signed in this browser.
import { Account, Address, Asset, BASE_FEE, Contract, nativeToScVal, rpc, scValToNative, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import type { Keypair, Transaction } from "@stellar/stellar-sdk";
import { claimKey, recordKey } from "yonder-kit/beacon";
import { certificateId } from "yonder-kit/galaxy";
import { Refusal, spot } from "./chain.ts";
import type { Chain, Hunt, Hunter, Place, Receipt, Rules, Snapshot } from "./chain.ts";
import type { NETWORK } from "./config.ts";

const { ScVal } = xdr;
const u32 = (n: number) => nativeToScVal(n, { type: "u32" });
const i32 = (n: number) => nativeToScVal(n, { type: "i32" });
const text = (s: string) => ScVal.scvString(s);
const who = (address: string) => new Address(address).toScVal();
const bytes = (b: Uint8Array) => ScVal.scvBytes(b);

/** Players per request: each has two records, and Stellar answers for 200. */
const PAGE = 100;
/** Room for about 90 more people in a hunt's crew list. */
const SPARE_BYTES = 4096;
/** In stroops; Stellar gives back what storage does not use. */
const SPARE_FEE = 200_000;
/** How often to try again when others got in first. */
const TRIES = 5;

export class Stellar implements Chain {
  readonly contract: string;
  #net: typeof NETWORK;
  #server: rpc.Server;

  constructor(net: typeof NETWORK, contract: string) {
    this.#net = net;
    this.contract = contract;
    this.#server = new rpc.Server(net.rpc);
  }

  // --- Reading ---

  /** Records by key, decoded, in the order asked; undefined where there is none. */
  async #records(keys: xdr.LedgerKey[]): Promise<any[]> {
    if (!keys.length) return [];
    const { entries } = await this.#server.getLedgerEntries(...keys);
    const found = new Map(entries.map((e) => [e.key.toXDR("base64"), e.val]));
    return keys.map((k) => {
      const entry = found.get(k.toXDR("base64"));
      return entry && scValToNative(contractValue(entry));
    });
  }

  async snapshot(id: number): Promise<Snapshot | null> {
    const key = (name: string, ...rest: xdr.ScVal[]) => recordKey(this.contract, name, ...rest);
    const [hunt, hints, reveal, addresses = []] = await this.#records(["Hunt", "Hints", "Reveal", "Crew"].map((name) => key(name, u32(id))));
    if (!hunt) return null;
    const crew: Hunter[] = [];
    for (let from = 0; from < addresses.length; from += PAGE) {
      const some: string[] = addresses.slice(from, from + PAGE);
      const records = await this.#records([...some.map((a) => key("Player", u32(id), who(a))), ...some.map((a) => key("Pilot", who(a)))]);
      some.forEach((address, i) => {
        const [p, pilot] = [records[i], records[some.length + i]];
        if (p) crew.push({ address, nickname: p.nickname, joinedAt: Number(p.joined_at), place: p.place, solvedAt: Number(p.solved_at), home: pilot?.stars ? { x: pilot.x, y: pilot.y } : null });
      });
    }
    return {
      hunt: toHunt(id, hunt), crew,
      hints: (hints ?? []).map((h: any) => ({ at: Number(h.at), text: h.text })),
      revealed: reveal ? { x: reveal.x, y: reveal.y } : null,
    };
  }

  async claimed(stars: Place[]): Promise<Set<string>> {
    const claims = await this.#records(stars.map((s) => claimKey(this.contract, s.x, s.y)));
    return new Set(stars.filter((_, i) => claims[i]).map(spot));
  }

  async certificate(star: Place): Promise<string | null> {
    // Asking the contract to draw is free: the call is only simulated.
    const nobody = new Account("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF", "0");
    const result = await this.#server.simulateTransaction(this.#build(nobody, "token_uri", nativeToScVal(certificateId(star.x, star.y), { type: "u64" })));
    if (!rpc.Api.isSimulationSuccess(result)) return null;
    const uri: string = scValToNative(result.result!.retval);
    return JSON.parse(atob(uri.slice(uri.indexOf(",") + 1))).image;
  }

  // --- Writing ---

  async fund(address: string): Promise<void> {
    const answer = await fetch(`${this.#net.friendbot}?addr=${encodeURIComponent(address)}`);
    if (answer.ok) return;
    if (answer.status === 429) throw new Refusal(0, "Stellar's test faucet is busy. Wait a few seconds and try again.");
    // It also refuses an account it has already filled, which is fine.
    await this.#server.getAccount(address).catch(() => {
      throw new Refusal(0, "Stellar's test faucet did not answer. Please try again.");
    });
  }

  async createHunt(organiser: Keypair, r: Rules) {
    const rules = struct({
      title: text(r.title), clue: text(r.clue), lock: bytes(r.lock), token: who(Asset.native().contractId(this.#net.passphrase)),
      prize: nativeToScVal(r.prize, { type: "i128" }), places: u32(r.places), ends_at: nativeToScVal(BigInt(r.endsAt), { type: "u64" }), min_stars: u32(r.minStars),
    });
    const { value, ...receipt } = await this.#send(organiser, "create_hunt", who(organiser.publicKey()), rules);
    return { ...receipt, id: value as number };
  }

  join = (player: Keypair, hunt: number, nickname: string) => this.#send(player, "join", u32(hunt), who(player.publicKey()), text(nickname));
  claim = (pilot: Keypair, star: Place) => this.#send(pilot, "claim", who(pilot.publicKey()), i32(star.x), i32(star.y));
  hint = (organiser: Keypair, hunt: number, hint: string) => this.#send(organiser, "hint", u32(hunt), text(hint));
  reveal = (organiser: Keypair, hunt: number, star: Place) => this.#send(organiser, "reveal", u32(hunt), i32(star.x), i32(star.y));
  refund = (caller: Keypair, hunt: number) => this.#send(caller, "refund", u32(hunt));

  async solve(player: Keypair, hunt: number, signature: Uint8Array) {
    const { value, ...receipt } = await this.#send(player, "solve", u32(hunt), who(player.publicKey()), bytes(signature));
    return { ...receipt, place: value as number };
  }

  link = (receipt: Receipt) => `${this.#net.explorer}/tx/${receipt.hash}`;

  #build(source: Account, method: string, ...args: xdr.ScVal[]) {
    return new TransactionBuilder(source, { fee: String(Number(BASE_FEE) * 100), networkPassphrase: this.#net.passphrase })
      .addOperation(new Contract(this.contract).call(method, ...args))
      .setTimeout(60)
      .build();
  }

  /** Runs a call against the latest ledger, so that a refusal costs nothing, and
   *  gives it the resources it needs. In a crowd the records it shares, such as a
   *  hunt's crew list, may have grown by the time it lands, so it gets some room
   *  to spare; without it, most of a room joining at once was turned away. */
  async #prepare(draft: Transaction) {
    const run = await this.#server.simulateTransaction(draft);
    if (rpc.Api.isSimulationError(run)) throw refusal(run.error);
    const { instructions, diskReadBytes, writeBytes } = run.transactionData.build().resources;
    const fee = Math.ceil(Number(run.minResourceFee) * 1.3) + SPARE_FEE;
    run.transactionData.setResources(Math.ceil(instructions * 1.4) + 500_000, diskReadBytes, writeBytes + SPARE_BYTES).setResourceFee(fee);
    run.minResourceFee = String(fee);
    return rpc.assembleTransaction(draft, run).build();
  }

  /** Sends a call and waits until it is in a ledger. In a crowd, another call can
   *  change something between preparing and landing; then Stellar drops this one
   *  whole, so it is safe to prepare it afresh and try again. */
  async #send(signer: Keypair, method: string, ...args: xdr.ScVal[]): Promise<Receipt & { value: unknown }> {
    const start = performance.now();
    for (let left = TRIES; ; left--) {
      const draft = this.#build(await this.#server.getAccount(signer.publicKey()), method, ...args);
      const ready = await this.#prepare(draft);
      ready.sign(signer);
      const sent = await this.#server.sendTransaction(ready);
      if (sent.status !== "ERROR" && sent.status !== "TRY_AGAIN_LATER") {
        const done = await this.#server.pollTransaction(sent.hash, { attempts: 60, sleepStrategy: () => 700 });
        if (done.status === rpc.Api.GetTransactionStatus.SUCCESS)
          return { hash: sent.hash, seconds: (performance.now() - start) / 1000, value: done.returnValue && scValToNative(done.returnValue) };
        // Not known to have failed: sending it again could do it twice.
        if (done.status !== rpc.Api.GetTransactionStatus.FAILED) throw new Refusal(0, "Stellar is taking longer than usual. Look again in a minute before you retry.");
      }
      if (left <= 1) throw new Refusal(0, "Stellar is very busy. Please try again.");
      await new Promise((r) => setTimeout(r, 500 + Math.random() * 2500));
    }
  }
}

/** Finds the contract's error number in whatever the network said. */
function refusal(error: unknown): unknown {
  const code = String((error as Error)?.message ?? error).match(/Error\(Contract, #(\d+)\)/)?.[1];
  return code ? new Refusal(Number(code)) : error;
}

/** A contract struct: a map whose keys are symbols in alphabetical order. */
const struct = (fields: Record<string, xdr.ScVal>) =>
  ScVal.scvMap(Object.keys(fields).sort().map((k) => new xdr.ScMapEntry({ key: ScVal.scvSymbol(k), val: fields[k] })));

function contractValue(entry: xdr.LedgerEntryData): xdr.ScVal {
  if (entry.type !== "contractData") throw new Error(`not a contract record: ${entry.type}`);
  return entry.contractData.val;
}

function toHunt(id: number, h: any): Hunt {
  const r = h.rules;
  return {
    id, organiser: h.organiser, startedAt: Number(h.started_at), players: h.players, finders: h.finders, refunded: h.refunded,
    title: r.title, clue: r.clue, lock: new Uint8Array(r.lock), prize: BigInt(r.prize), places: r.places, endsAt: Number(r.ends_at), minStars: r.min_stars,
  };
}
