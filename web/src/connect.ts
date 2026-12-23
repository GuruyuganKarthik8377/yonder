// Connecting a wallet, step by step: find it, ask its owner, and wait until it
// is on the test network. Every page can open this.
import { plain } from "./chain.ts";
import { useWallet } from "./session.ts";
import { h, raiseCursor } from "./ui.ts";
import { address, installed, rightNetwork, WALLET, WALLET_SITE } from "./wallet.ts";

/** How often to look whether they have switched networks. */
const LOOK_MS = 1200;

/** Resolves to the wallet's address, or null if they closed the dialog. */
export function connect(): Promise<string | null> {
  return new Promise((done) => {
    const body = h("div"), box = h("dialog.log.log--dialog.connect", { ariaLabel: "Connect a wallet" },
      h("div.m-head", {}, h("h2", {}, "Connect a wallet"), h("button.m-close", { type: "button", onclick: () => box.close() }, "Close ✕")), body);
    let result: string | null = null;
    box.onclose = () => (box.remove(), done(result));
    const say = (...parts: (Node | false)[]) => body.replaceChildren(...parts.filter((p) => p !== false));
    const waiting = (text: string, ...more: (Node | false)[]) => say(h("p", { role: "status" }, h("span.pending", {}, text)), ...more);
    const button = (text: string, onclick: () => void) => h("button.contact-button", { type: "button", onclick }, text);

    async function start() {
      waiting(`Looking for ${WALLET}`);
      if (!(await installed())) return missing();
      waiting(`${WALLET} is asking you`, h("p", {}, `Say yes there to let Yonder see your account's address. If you can't see its window, click its icon at the top of your browser.`), safe());
      const chosen = await address();
      while (box.open && !(await rightNetwork())) {
        waiting("Waiting for the test network", h("p", {}, `${WALLET} is on another network. Open it, choose `, h("strong", {}, "Test Net"), " from its list of networks, and this will go on by itself."), safe());
        await new Promise((r) => setTimeout(r, LOOK_MS));
      }
      if (!box.open) return;
      useWallet(chosen);
      result = chosen;
      box.close();
    }
    const missing = () => say(
      h("p", {}, `${WALLET} is Stellar's best known wallet. It used to be called Freighter. This browser doesn't have it yet, or it is turned off.`),
      h("ol.how", {},
        h("li", {}, "Get it from ", h("a", { href: WALLET_SITE, target: "_blank", rel: "noreferrer" }, "varialwallet.com"), "."),
        h("li", {}, "Make a new wallet in it, just for trying things out."),
        h("li", {}, "Come back here.")),
      h("div.log__actions", {}, button("I have it now", () => location.reload())),
      h("p.note", {}, "You don't need one to play. A guest account can do everything here."));
    const safe = () => h("p.note", {}, "Yonder only uses Stellar's test network, so it can't touch real money. Your wallet will show you each request before it signs anything.");
    const failed = (e: unknown) => box.open && say(h("p.form-err", { role: "alert" }, plain(e)), h("div.log__actions", {}, button("Try again", attempt)));
    const attempt = () => void start().catch(failed);

    document.body.append(box);
    box.showModal();
    raiseCursor();
    attempt();
  });
}

