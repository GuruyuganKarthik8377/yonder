// The real chain: reads records straight from Stellar's ledger, and sends
// transactions signed in this browser.
import { Account, Address, Asset, BASE_FEE, Contract, nativeToScVal, rpc, scValToNative, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import type { Keypair } from "@stellar/stellar-sdk";
import { claimKey, recordKey } from "yonder-kit/beacon";
import { Refusal, spot } from "./chain.ts";
import type { Chain, Hunt, Hunter, Place, Receipt, Rules, Snapshot } from "./chain.ts";
import type { NETWORK } from "./config.ts";

const { ScVal } = xdr;
const u32 = (n: number) => nativeToScVal(n, { type: "u32" });
const i32 = (n: number) => nativeToScVal(n, { type: "i32" });
const text = (s: string) => ScVal.scvString(s);
const who = (address: string) => new Address(address).toScVal();
const bytes = (b: Uint8Array) => ScVal.scvBytes(b);

/** Players per request: each needs one record, and 200 is Stellar's limit. */
const PAGE = 190;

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
    const [hunt, hints, reveal] = await this.#records([key("Hunt", u32(id)), key("Hints", u32(id)), key("Reveal", u32(id))]);
    if (!hunt) return null;
    const crew: Hunter[] = [];
    for (let from = 0; from < hunt.players; from += PAGE) {
      const seats = Array.from({ length: Math.min(PAGE, hunt.players - from) }, (_, i) => key("Player", u32(id), u32(from + i)));
      const players = (await this.#records(seats)).filter(Boolean);
      const pilots = await this.#records(players.map((p) => key("Pilot", who(p.address))));
      players.forEach((p, i) => crew.push({
        address: p.address, nickname: p.nickname, joinedAt: Number(p.joined_at), place: p.place, solvedAt: Number(p.solved_at),
        home: pilots[i]?.stars ? { x: pilots[i].x, y: pilots[i].y } : null,
      }));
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
    const [claim] = await this.#records([claimKey(this.contract, star.x, star.y)]);
    if (!claim) return null;
    // Asking the contract to draw is free: the call is only simulated.
    const nobody = new Account("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF", "0");
    const result = await this.#server.simulateTransaction(this.#build(nobody, "token_uri", u32(claim.id)));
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

  async #send(signer: Keypair, method: string, ...args: xdr.ScVal[]): Promise<Receipt & { value: unknown }> {
    const draft = this.#build(await this.#server.getAccount(signer.publicKey()), method, ...args);
    // Preparing runs the call first, so a refusal costs nothing.
    const ready = await this.#server.prepareTransaction(draft).catch((e) => { throw refusal(e); });
    ready.sign(signer);
    const start = performance.now();
    let sent = await this.#server.sendTransaction(ready);
    for (let tries = 0; sent.status === "TRY_AGAIN_LATER" && tries < 5; tries++) {
      await new Promise((r) => setTimeout(r, 2000));
      sent = await this.#server.sendTransaction(ready);
    }
    if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") throw new Refusal(0, "Stellar is busy. Please try again.");
    const done = await this.#server.pollTransaction(sent.hash, { attempts: 60, sleepStrategy: () => 700 });
    if (done.status === rpc.Api.GetTransactionStatus.SUCCESS)
      return { hash: sent.hash, seconds: (performance.now() - start) / 1000, value: done.returnValue && scValToNative(done.returnValue) };
    if (done.status === rpc.Api.GetTransactionStatus.FAILED) throw refusal(JSON.stringify(done.diagnosticEventsXdr ?? ""), "It did not go through: something changed at the last moment. Please try again.");
    throw new Refusal(0, "Stellar is taking longer than usual. Look again in a minute before you retry.");
  }
}

/** Finds the contract's error number in whatever the network said. */
function refusal(error: unknown, otherwise?: string): unknown {
  const code = String((error as Error)?.message ?? error).match(/Error\(Contract, #(\d+)\)/)?.[1];
  if (code) return new Refusal(Number(code));
  return otherwise ? new Refusal(0, otherwise) : error;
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
