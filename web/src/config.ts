// Which contract and network this site talks to. Test network only: guest
// accounts are made in the browser, which is no way to keep real money.
export const NETWORK = {
  name: "Stellar testnet",
  passphrase: "Test SDF Network ; September 2015",
  rpc: "https://soroban-testnet.stellar.org",
  friendbot: "https://friendbot.stellar.org",
  explorer: "https://stellar.expert/explorer/testnet",
};

/** The deployed contract. `VITE_CONTRACT` replaces it for a test copy. */
export const CONTRACT: string = import.meta.env?.VITE_CONTRACT ?? "";

/** One XLM, in the contract's smallest unit. */
export const XLM = 10_000_000n;
