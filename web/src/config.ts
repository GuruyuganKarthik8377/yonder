// Which contract and network this site talks to. Test network only: guest
// accounts are made in the browser, which is no way to keep real money.
export const NETWORK = {
  name: "Stellar testnet",
  passphrase: "Test SDF Network ; September 2015",
  rpc: "https://soroban-testnet.stellar.org",
  friendbot: "https://friendbot.stellar.org",
  explorer: "https://stellar.expert/explorer/testnet",
};

/** The deployed contract: a TEST COPY from 22 Dec 2026, until the final one.
 *  `VITE_CONTRACT` replaces it. */
export const CONTRACT: string = import.meta.env?.VITE_CONTRACT ?? "CDJ77A6447NZPC7RR5SSJDSZFGR4UGXGMFARWXKJ6O7X2GZD2TJLT7UJ";

/** One XLM, in the contract's smallest unit. */
export const XLM = 10_000_000n;

/** About how often Stellar closes a ledger. One ledger is one planet day. */
export const LEDGER_MS = 5000;

export const COORD_MAX = 1_000_000;
