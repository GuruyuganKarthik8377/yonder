// Stellar's ledger number, counted on between readings so that planets glide.
import { LEDGER_MS, NETWORK } from "./config.ts";

const EVERY = 8000;

async function latest(): Promise<{ sequence: number; closeTime: string }> {
  const answer = await fetch(NETWORK.rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getLatestLedger" }),
  });
  return (await answer.json()).result;
}

export class Clock {
  online = false;
  /** The last ledger read; 0 before the first. */
  ledger = 0;
  #closed = 0; // when that ledger closed, in Unix seconds
  #at = performance.now();
  #heard: (() => void)[] = [];

  async start() {
    await this.#sync();
    setInterval(() => document.hidden || void this.#sync(), EVERY);
  }
  async #sync() {
    try {
      const { sequence, closeTime } = await latest();
      this.ledger = sequence;
      this.#closed = Number(closeTime);
      this.#at = performance.now();
      this.online = true;
    } catch {
      this.online = false; // keeps counting from the last one it knew
    }
    this.#heard.forEach((f) => f());
  }
  onSync(f: () => void) {
    this.#heard.push(f);
  }
  /** The ledger now, with a fraction. */
  now = () => this.ledger + (performance.now() - this.#at) / LEDGER_MS;
  /** The time by Stellar's clock, in Unix seconds, or by this device's until Stellar has answered. */
  unix = () => (this.#closed ? this.#closed + (performance.now() - this.#at) / 1000 : Date.now() / 1000);
}
