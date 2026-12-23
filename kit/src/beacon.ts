// Beacons. A claimed star shines as brightly as its record on Stellar has life
// left. Stellar archives records nobody renews, and lets anyone renew any of
// them, so anyone can relight any star. An archived claim is not lost: it can be
// restored.
import { Address, nativeToScVal, Operation, SorobanDataBuilder, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import type { rpc, Transaction } from "@stellar/stellar-sdk";

/** Ledgers close about every 5 seconds. */
export const LEDGERS_PER_DAY = 17_280;
/** The life the contract gives a new claim: LIFE in its store.rs. On mainnet a
 *  record starts with more, so its beacon only begins to dim later. */
export const FULL_LIFE = 45 * LEDGERS_PER_DAY;

export interface Beacon {
  /** 1 for a new claim, 0 when it goes out. */
  brightness: number;
  daysLeft: number;
  /** The last ledger it shines in. */
  until: number;
}

/** What a record's life looks like at a ledger. */
export function beaconAt(until: number, ledger: number): Beacon {
  const left = Math.max(0, until - ledger);
  return { until, brightness: Math.min(1, left / FULL_LIFE), daysLeft: left / LEDGERS_PER_DAY };
}

/** The ledger key of one of the contract's records: Key in its store.rs. */
export const recordKey = (contract: string, name: string, ...rest: xdr.ScVal[]) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(contract).toScAddress(),
      key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(name), ...rest]),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
const i32 = (n: number) => nativeToScVal(n, { type: "i32" });

/** The ledger key of the claim on the star at (x, y). */
export const claimKey = (contract: string, x: number, y: number) => recordKey(contract, "Claim", i32(x), i32(y));

/** Reads beacons in one request, in the order given; null for a star nobody has
 *  claimed, or whose record is archived. At most 200 stars. */
export async function readBeacons(server: rpc.Server, contract: string, stars: { x: number; y: number }[]): Promise<(Beacon | null)[]> {
  if (!stars.length) return []; // the network refuses an empty question
  const keys = stars.map((s) => claimKey(contract, s.x, s.y));
  const { entries, latestLedger } = await server.getLedgerEntries(...keys);
  const until = new Map(entries.map((e) => [e.key.toXDR("base64"), e.liveUntilLedgerSeq ?? 0]));
  return keys.map((k) => {
    const last = until.get(k.toXDR("base64"));
    return last === undefined || last < latestLedger ? null : beaconAt(last, latestLedger);
  });
}

/** A transaction, ready to sign, that gives a claim its full life again. */
export async function relight(server: rpc.Server, passphrase: string, payer: string, contract: string, star: { x: number; y: number }, now = Date.now() / 1000): Promise<Transaction> {
  const tx = new TransactionBuilder(await server.getAccount(payer), { fee: "100", networkPassphrase: passphrase })
    .addOperation(Operation.extendFootprintTtl({ extendTo: FULL_LIFE }))
    .setSorobanData(new SorobanDataBuilder().setReadOnly([claimKey(contract, star.x, star.y)]).build())
    .setTimebounds(0, Math.floor(now) + 60)
    .build();
  return server.prepareTransaction(tx);
}
