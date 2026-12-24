// Connecting a wallet, step by step: find it, ask its owner, and wait until it
// is on the test network. Every page can open this.
import { useWallet } from "./session.ts";
import { stepped } from "./steps.ts";
import type { Steps } from "./steps.ts";
import { h } from "./ui.ts";
import { address, installed, rightNetwork, WALLET, WALLET_SITE } from "./wallet.ts";

/** How often to look whether they have switched networks. */
const LOOK_MS = 1200;

/** Resolves to the wallet's address, or null if they closed the dialog. */
export const connect = () => stepped<string>("Connect a wallet", (steps) => reach(steps, (chosen) => (useWallet(chosen), steps.done(chosen))));

/** Finds the wallet and has it say its address, then goes on. */
export async function reach(steps: Steps<unknown>, then: (address: string) => void) {
  steps.waiting(`Looking for ${WALLET}`);
  if (!(await installed())) return missing(steps);
  steps.waiting(`${WALLET} is asking you`, h("p", {}, `Say yes there to let Yonder see your account's address. If you can't see its window, click its icon at the top of your browser.`), safe());
  const chosen = await address();
  while (steps.open() && !(await rightNetwork())) {
    steps.waiting("Waiting for the test network", h("p", {}, `${WALLET} is on another network. Open it, choose `, h("strong", {}, "Test Net"), " from its list of networks, and this will go on by itself."), safe());
    await new Promise((r) => setTimeout(r, LOOK_MS));
  }
  if (steps.open()) then(chosen);
}

const missing = (steps: Steps<unknown>) => steps.say(
  h("p", {}, `${WALLET} is Stellar's best known wallet. It used to be called Freighter. This browser doesn't have it yet, or it is turned off.`),
  h("ol.how", {},
    h("li", {}, "Get it from ", h("a", { href: WALLET_SITE, target: "_blank", rel: "noreferrer" }, "varialwallet.com"), "."),
    h("li", {}, "Make a new wallet in it, just for trying things out."),
    h("li", {}, "Come back here.")),
  h("div.log__actions", {}, steps.button("I have it now", () => location.reload())),
  h("p.note", {}, "You don't need one to play. A guest account can do everything here."));
const safe = () => h("p.note", {}, "Yonder only uses Stellar's test network, so it can't touch real money. Your wallet will show you each request before it signs anything.");
