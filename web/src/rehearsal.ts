// A stand-in for Stellar that keeps everything in this browser, for trying the
// screens without a network. It follows the contract's rules, and tabs share it.
// Only the development server offers it.
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { answer } from "yonder-kit/hunt";
import { CODE_LIFE, genuine, invite, inviter, lastLedger, signedBy } from "yonder-kit/meet";
import { OLD_CODE, Refusal, RETIRED, spot, USED_CODE } from "./chain.ts";
import { LEDGER_MS, NETWORK } from "./config.ts";
import type { Chain, Discovery, Gathering, Hunter, Keys, Pilot, Place, Receipt, Rules, Snapshot } from "./chain.ts";
import type { Signer } from "./signer.ts";

interface Saved {
  hunts: (Omit<Snapshot, "hunt"> & { hunt: Omit<Snapshot["hunt"], "lock" | "prize"> & { lock: number[]; prize: string } })[];
  claims: Record<string, string>;
  dedications?: Record<string, string>;
  events?: Record<string, { at: number; hunt: number; event: string }>;
  pilots: Record<string, { stars: number; home: Place }>;
  /** Codes that have been used. */
  codes?: string[];
  /** Accounts that have been handed to another key. */
  keys?: Record<string, Keys>;
}
type Store = Pick<Storage, "getItem" | "setItem">;

const KEY = "yonder rehearsal";

export class Rehearsal implements Chain {
  readonly contract = "CABQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGAYDAMBQGCK3";
  #store: Store;
  #delay: number;
  #exists: (x: number, y: number) => boolean;

  constructor(store: Store, exists: (x: number, y: number) => boolean, delay = 900) {
    this.#store = store;
    this.#exists = exists;
    this.#delay = delay;
  }

  #load = (): Saved => JSON.parse(this.#store.getItem(KEY) ?? '{"hunts":[],"claims":{},"pilots":{}}');

  async #change<T>(work: (s: Saved, now: number) => T): Promise<Receipt & { value: T }> {
    await new Promise((r) => setTimeout(r, this.#delay));
    const saved = this.#load();
    const value = work(saved, Math.floor(Date.now() / 1000));
    this.#store.setItem(KEY, JSON.stringify(saved));
    return { hash: "rehearsal", seconds: this.#delay / 1000, fee: 0, value };
  }

  async snapshot(id: number): Promise<Snapshot | null> {
    const h = this.#load().hunts[id];
    return h ? { ...h, hunt: { ...h.hunt, lock: new Uint8Array(h.hunt.lock), prize: BigInt(h.hunt.prize) } } : null;
  }

  async gatherings(): Promise<Gathering[]> {
    const all = await Promise.all(this.#load().hunts.map((_, id) => this.snapshot(id)));
    return all.filter((s) => s !== null && s.hunt.listed).reverse() as Gathering[];
  }

  async claimed(stars: Place[]) {
    const { claims } = this.#load();
    return new Set(stars.map(spot).filter((s) => claims[s]));
  }

  async discovery(star: Place): Promise<Discovery | null> {
    const pilot = this.#load().claims[spot(star)];
    return pilot ? { pilot, ledger: 0, points: 0, beacon: null, ...this.#story(star) } : null;
  }
  #story(star: Place) {
    const { dedications, events } = this.#load();
    return { dedicatedTo: dedications?.[spot(star)] ?? null, ...(events?.[spot(star)] ?? { at: 0, hunt: null, event: null }) };
  }
  async sky(address: string) {
    return (await this.news()).filter((c) => c.pilot === address).map((c) => ({ ...c, beacon: null, ...this.#story(c) }));
  }
  async pilot(address: string): Promise<Pilot> {
    const p = this.#load().pilots[address];
    return p ? { ...p, points: 0 } : { stars: 0, points: 0, home: null };
  }
  async news() {
    return Object.entries(this.#load().claims).map(([at, pilot]) => ({ pilot, points: 0, ledger: 0, x: Number(at.split(",")[0]), y: Number(at.split(",")[1]) })).reverse();
  }
  star = async () => null;
  relight = () => this.#change(() => undefined);
  about = () => "";
  certificate = async () => null;
  fund = async () => new Promise<void>((r) => setTimeout(r, this.#delay));
  link = () => "";

  #keys = (s: Saved, account: string): Keys => s.keys?.[account] ?? { own: true, others: [] };
  keys = async (accounts: string[]) => accounts.map((a) => this.#keys(this.#load(), a));
  heldBy = async (key: string) => Object.entries(this.#load().keys ?? {}).filter(([, k]) => k.others.includes(key)).map(([address, keys]) => ({ address, keys }));
  share = (owner: Signer, key: string) => this.#change((s) => {
    const account = owner.publicKey(), { own, others } = this.#keys(s, account);
    if (!own) throw new Refusal(0, RETIRED);
    s.keys = { ...s.keys, [account]: { own, others: [...new Set([...others, key])] } };
  });
  retire = (keeper: Signer) => this.#change((s) => {
    const account = keeper.publicKey(), { others } = this.#keys(s, account);
    if (!others.includes(keeper.by())) throw new Refusal(0, RETIRED);
    s.keys = { ...s.keys, [account]: { own: false, others } };
  });

  async createHunt(organiser: Signer, r: Rules) {
    const { value, ...receipt } = await this.#change((s, now) => {
      if (r.endsAt <= now || r.endsAt - now > 30 * 86400) throw new Refusal(6);
      if (!r.title || r.title.length > 60 || !r.clue || r.clue.length > 280) throw new Refusal(5);
      if (r.prize < 0n || r.places < 1 || r.places > 1000) throw new Refusal(4);
      const id = s.hunts.length;
      s.hunts.push({
        hunt: { ...r, id, lock: [...r.lock], prize: String(r.prize), organiser: organiser.publicKey(), startedAt: now, players: 0, finders: 0, refunded: false },
        hints: [], crew: [], revealed: null,
      });
      return id;
    });
    return { ...receipt, id: value };
  }

  join = (player: Signer, id: number, nickname: string) => this.#change((s, now) => {
    const h = open(s, id, now), address = player.publicKey();
    if (h.crew.some((p) => p.address === address)) throw new Refusal(9);
    if (!/^[A-Za-z0-9 _-]{1,20}$/.test(nickname) || !/[A-Za-z0-9]/.test(nickname)) throw new Refusal(5);
    if ((s.pilots[address]?.stars ?? 0) < h.hunt.minStars) throw new Refusal(16);
    h.crew.push({ address, nickname, joinedAt: now, place: 0, solvedAt: 0, home: null, settledAt: 0, met: [] } satisfies Hunter);
    h.hunt.players++;
  });

  claim = (pilot: Signer, star: Place) => this.#change((s) => this.#claim(s, pilot, star));
  #claim(s: Saved, pilot: Signer, star: Place) {
    if (s.claims[spot(star)]) throw new Refusal(2);
    if (!this.#exists(star.x, star.y)) throw new Refusal(1);
    const address = pilot.publicKey();
    s.claims[spot(star)] = address;
    s.pilots[address] = { stars: (s.pilots[address]?.stars ?? 0) + 1, home: { x: star.x, y: star.y } };
  }

  settle = (player: Signer, id: number, star: Place) => this.#change((s, now) => {
    const h = open(s, id, now), me = h.crew.find((p) => p.address === player.publicKey());
    if (!me) throw new Refusal(10);
    if (me.home) throw new Refusal(21);
    this.#claim(s, player, star);
    me.home = { x: star.x, y: star.y };
    me.settledAt = now;
    s.events = { ...s.events, [spot(star)]: { at: now, hunt: id, event: h.hunt.title } };
  });

  #ledger = () => Math.floor(Date.now() / LEDGER_MS);
  invite = (player: Signer, id: number, life = CODE_LIFE) => invite(player.publicKey(), player.approve, this.contract, id, this.#ledger() + life, NETWORK.passphrase, player.by());
  meet = (player: Signer, id: number, code: string) => this.#change((s, now) => {
    const [a, b] = [inviter(code), player.publicKey()];
    if (a === b) throw new Refusal(24);
    if (!genuine(code, this.contract, id, NETWORK.passphrase) || this.#ledger() > lastLedger(code)) throw new Refusal(0, OLD_CODE);
    const keys = this.#keys(s, a), by = signedBy(code);
    if (by === a ? !keys.own : !keys.others.includes(by)) throw new Refusal(0, OLD_CODE);
    if (s.codes?.includes(code)) throw new Refusal(0, USED_CODE);
    const h = open(s, id, now), [host, guest] = [a, b].map((address) => h.crew.find((p) => p.address === address));
    if (!host || !guest) throw new Refusal(10);
    if (!host.home || !guest.home) throw new Refusal(23);
    if (host.met.some((star) => spot(star) === spot(guest.home!))) throw new Refusal(22);
    host.met.push(guest.home);
    guest.met.push(host.home);
    s.codes = [...(s.codes ?? []), code];
  });

  dedicate = (pilot: Signer, star: Place, to: string) => this.#change((s) => {
    const at = spot(star);
    if (s.claims[at] !== pilot.publicKey()) throw new Refusal(19);
    if (s.dedications?.[at]) throw new Refusal(20);
    s.dedications = { ...s.dedications, [at]: to };
  });

  async solve(player: Signer, id: number, signature: Uint8Array) {
    const { value, ...receipt } = await this.#change((s, now) => {
      const h = open(s, id, now), me = h.crew.find((p) => p.address === player.publicKey());
      if (!me) throw new Refusal(10);
      if (me.place) throw new Refusal(11);
      if (h.hunt.finders >= h.hunt.places) throw new Refusal(12);
      const lock = Keypair.fromPublicKey(StrKey.encodeEd25519PublicKey(new Uint8Array(h.hunt.lock)));
      if (!lock.verify(answer(this.contract, id, me.address), signature)) throw new Refusal(0, "That is not the hidden star.");
      me.solvedAt = now;
      return (me.place = ++h.hunt.finders);
    });
    return { ...receipt, place: value };
  }

  hint = (organiser: Signer, id: number, text: string) => this.#change((s, now) => {
    const h = mine(open(s, id, now), organiser);
    if (!text || text.length > 140) throw new Refusal(5);
    if (h.hints.length >= 10) throw new Refusal(17);
    h.hints.push({ at: now, text });
  });

  reveal = (organiser: Signer, id: number, star: Place) => this.#change((s, now) => {
    mine(over(s, id, now), organiser).revealed = { x: star.x, y: star.y };
  });

  refund = (_: Signer, id: number) => this.#change((s, now) => {
    const h = over(s, id, now);
    if (h.hunt.refunded) throw new Refusal(13);
    h.hunt.refunded = true;
  });
}

function find(s: Saved, id: number) {
  if (!s.hunts[id]) throw new Refusal(3);
  return s.hunts[id];
}
function open(s: Saved, id: number, now: number) {
  if (now >= find(s, id).hunt.endsAt) throw new Refusal(7);
  return find(s, id);
}
function over(s: Saved, id: number, now: number) {
  if (now < find(s, id).hunt.endsAt) throw new Refusal(8);
  return find(s, id);
}
function mine(h: Saved["hunts"][number], organiser: Signer) {
  if (h.hunt.organiser !== organiser.publicKey()) throw new Refusal(0, "Only the organiser can do this.");
  return h;
}
