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

/** The final contract, deployed on 25 Dec 2026. `VITE_CONTRACT` replaces it, for tests. */
export const CONTRACT: string = import.meta.env?.VITE_CONTRACT ?? "CCMXZ53NGYDMTFLXLJTTGOUI4MQB74A32IK6K5CEGQLCB3RFJ4JJCF4H";

/** One XLM, in the contract's smallest unit. */
export const XLM = 10_000_000n;

/** About how often Stellar closes a ledger. One ledger is one planet day. */
export const LEDGER_MS = 5000;

export const COORD_MAX = 1_000_000;
