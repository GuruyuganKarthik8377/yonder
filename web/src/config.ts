// Which contract and network this site talks to. Test network only: guest
// accounts are made in the browser, which is no way to keep real money.
export const NETWORK = {
  name: "Stellar testnet",
  passphrase: "Test SDF Network ; September 2015",
  rpc: "https://soroban-testnet.stellar.org",
  horizon: "https://horizon-testnet.stellar.org",
  friendbot: "https://friendbot.stellar.org",
  explorer: "https://stellar.expert/explorer/testnet",
};

/** The deployed contract: a TEST COPY from 23 Dec 2026, until the final one.
 *  `VITE_CONTRACT` replaces it. */
export const CONTRACT: string = import.meta.env?.VITE_CONTRACT ?? "CCP3WSUETO4IZQTCJLWPZFP7GQRRG2VASFSC64C6SCSWIUUCV3CIRWHQ";

/** One XLM, in the contract's smallest unit. */
export const XLM = 10_000_000n;

/** About how often Stellar closes a ledger. One ledger is one planet day. */
export const LEDGER_MS = 5000;

export const COORD_MAX = 1_000_000;
