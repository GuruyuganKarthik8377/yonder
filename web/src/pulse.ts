// Stellar's traffic, for the sky: how many transactions each new ledger held,
// and how many stars were claimed in Yonder. Two small questions every ten
// seconds, none while the page is hidden, and fewer while the network struggles.
import type { NETWORK } from "./config.ts";

const EVERY = 10_000, SLOWEST = 160_000;
/** The contract's "claimed" announcement, as Stellar's filters want it. */
export const CLAIMED = "AAAADwAAAAdjbGFpbWVkAA==";

interface LedgerRecord {
  sequence: number;
  successful_transaction_count: number;
}
export interface Beat {
  /** Transactions since the last beat. */
  transactions: number;
  /** Stars claimed since the last beat. */
  claims: number;
}

/** The transactions in the ledgers after `last`, and the newest ledger. The first
 *  time, only the newest ledger counts. */
export function since(records: LedgerRecord[], last: number) {
  const newest = Math.max(last, ...records.map((r) => r.sequence)), after = last || newest - 1;
  return { newest, transactions: records.filter((r) => r.sequence > after).reduce((n, r) => n + r.successful_transaction_count, 0) };
}

/** Tells `hear` about new traffic, for as long as the page is open. */
export function pulse(net: typeof NETWORK, contract: string, hear: (b: Beat, sec: number) => void) {
  let last = 0, claimsFrom = 0, wait = EVERY;
  const claims = async () => {
    if (!claimsFrom) return (claimsFrom = last + 1), 0;
    const body = { jsonrpc: "2.0", id: 1, method: "getEvents", params: { startLedger: claimsFrom, filters: [{ type: "contract", contractIds: [contract], topics: [[CLAIMED, "*"]] }], pagination: { limit: 50 } } };
    const { result } = await (await fetch(net.rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(EVERY) })).json();
    if (!result) return 0; // it has not reached that ledger yet
    claimsFrom = result.latestLedger + 1;
    return result.events.length as number;
  };
  const beat = async () => {
    if (!document.hidden)
      try {
        const answer = await fetch(`${net.horizon}/ledgers?order=desc&limit=6`, { signal: AbortSignal.timeout(EVERY) });
        if (!answer.ok) throw new Error(`${answer.status}`);
        const { newest, transactions } = since((await answer.json())._embedded.records, last);
        last = newest;
        hear({ transactions, claims: await claims().catch(() => 0) }, EVERY / 1000);
        wait = EVERY;
      } catch {
        wait = Math.min(SLOWEST, wait * 2); // the sky goes quiet, and nothing else is lost
      }
    setTimeout(beat, wait);
  };
  void beat();
}
