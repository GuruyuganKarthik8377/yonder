// Keeping a guest account. Its key lives in one browser, and is gone if that
// browser's data is. On Stellar an account can change its keys, so a guest can
// hand theirs to a wallet and keep the same address, stars and money.
//
//   1. The guest's key lets the wallet's key sign for the account too.
//   2. The wallet's key retires the guest's.
//
// The wallet signs the second step itself. So if it can't sign for this account
// after all, the guest's key still works and nobody is locked out.
import { StrKey } from "@stellar/stellar-sdk";
import type { Chain, Receipt } from "./chain.ts";
import { reach } from "./connect.ts";
import { KEEP, pageUrl } from "./live.ts";
import type { Scanner } from "./scan.ts";
import { guest, handedOver, hasGuest, letGo, markHandedOver, useWallet, wallet } from "./session.ts";
import { written } from "./sheet.ts";
import { stepped } from "./steps.ts";
import type { Steps } from "./steps.ts";
import { h, short } from "./ui.ts";
import { canHaveWallet, Wallet, WALLET } from "./wallet.ts";

/** How often to look on Stellar for what the other device did. */
const LOOK_MS = 3000;
const rest = () => new Promise((r) => setTimeout(r, LOOK_MS));
type Keeping = Steps<true>;

/** Someone wants to keep the guest account in this browser. Resolves to true once a wallet has it. */
export const keep = (chain: Chain) => stepped<true>("Keep your account", (steps) => (canHaveWallet() ? offer(chain, steps) : elsewhere(chain, steps)));

function offer(chain: Chain, steps: Keeping) {
  const mine = guest().publicKey();
  steps.say(
    h("p", {}, "This account's key lives only in this browser. Clear the browser's data, and your stars are out of reach for good."),
    h("p", {}, `Hand it to your own wallet instead. Your address, stars, meetings and test money all stay as they are. Only the key changes.`),
    h("div.log__actions", {}, steps.button(`Keep it with ${WALLET}`, () => steps.go(() => reach(steps, (to) => steps.go(async () => {
      if (handedOver() && (await chain.keys([mine]))[0]?.others.includes(to)) return finish(chain, steps, to, mine);
      steps.waiting("Letting your wallet in", h("p", {}, "This browser is signing the first of two steps."));
      await chain.share(guest(), to);
      markHandedOver();
      finish(chain, steps, to, mine);
    }))))),
    h("p.note", {}, `Your account is ${short(mine)}. Afterwards only your wallet can sign for it, so if you are in the middle of a hunt, finish that first.`));
}

/** The wallet's half, on the computer it lives on. */
function finish(chain: Chain, steps: Keeping, to: string, account: string) {
  steps.say(
    h("p", {}, `One step left. ${WALLET} will ask you to take over `, h("strong", {}, short(account)), ". It signs this itself, which proves that it can. From then on, the key in the browser no longer works."),
    h("div.log__actions", {}, steps.button("Take it over", () => steps.go(async () => {
      steps.waiting(`Asking ${WALLET}`);
      const receipt = await chain.retire(new Wallet(to, account));
      if (hasGuest() && guest().publicKey() === account) letGo();
      useWallet(to, account);
      yours(chain, steps, account, receipt);
    }))),
    h("p.note", {}, "If you stop here, nothing is lost: both keys work until you go on."));
}

const yours = (chain: Chain, steps: Keeping, account: string, receipt?: Receipt) => steps.say(
  h("p", {}, "It's yours to keep. ", h("strong", {}, short(account)), " still has the same address, stars and meetings. Only its key changed."),
  receipt && written(chain, receipt),
  h("p.note", {}, `${WALLET} lists its own account, not this one. Connect it in Yonder, on any computer, and you can play as this account.`),
  h("div.log__actions", {}, steps.button("Done", () => steps.done(true))));

/** A phone can't have the wallet, so it takes the account to a computer that has. */
function elsewhere(chain: Chain, steps: Keeping) {
  steps.say(
    h("p", {}, "This account's key lives only in this phone's browser. Clear the browser's data, and your stars are out of reach for good."),
    h("p", {}, "On a computer, you can hand it to your own wallet. Your address, stars and meetings stay as they are. Only the key changes."),
    h("ol.how", {},
      h("li", {}, "On a computer, open ", h("strong", {}, location.host + location.pathname.replace(/\/$/, "")), "."),
      h("li", {}, `At the top right, connect the ${WALLET} wallet.`),
      h("li", {}, "Choose ", h("strong", {}, "Take in a guest account"), "."),
      h("li", {}, "Scan the code it shows.")),
    h("div.log__actions", {}, steps.button("Scan the code", () => steps.go(() => look(chain, steps)))));
}
async function look(chain: Chain, steps: Keeping) {
  steps.waiting("Starting the camera");
  const { scan } = await import("./scan.ts"), wrong = h("p.form-err", { role: "alert" });
  let camera: Scanner | null = null;
  const stop = () => {
    camera?.stop();
    camera = null;
  };
  steps.box.addEventListener("close", stop);
  camera = await scan((text) => {
    const to = text.match(KEEP)?.[1];
    if (!to) return void (wrong.textContent = "That is another kind of code. Look for the one under Take in a guest account.");
    if (camera) stop(), steps.go(() => hand(chain, steps, to));
  }).catch(() => null);
  if (!steps.open()) return stop();
  if (!camera) return steps.say(h("p", {}, "The camera can't start here. Scan the code with your phone's own camera app instead: it opens this page by itself."));
  steps.say(h("p", {}, "Point your camera at the code on the computer."), h("div.code", {}, camera.view), wrong);
}

/** This device has the guest account, and `to` is the wallet on the other one. */
export const handOver = (chain: Chain, to: string) => stepped<true>("Keep your account", (steps) => hand(chain, steps, to));
function hand(chain: Chain, steps: Keeping, to: string) {
  if (!hasGuest() || !StrKey.isValidEd25519PublicKey(to)) return steps.say(
    h("p", {}, "There is no guest account in this browser to hand over."),
    h("p.note", {}, "Each browser keeps its own. Scan the code with the browser you played in."));
  const mine = guest().publicKey();
  steps.say(
    h("p", {}, "Hand your account ", h("strong", {}, short(mine)), " to the wallet ", h("strong", {}, short(to)), "?"),
    h("p", {}, "Your address, stars and meetings stay as they are. Whoever holds that wallet will control the account, so only go on if it is yours."),
    h("div.log__actions", {}, steps.button("Hand it over", () => steps.go(async () => {
      steps.waiting("Letting your wallet in");
      await chain.share(guest(), to);
      markHandedOver();
      steps.waiting("Now look at the computer", h("p", {}, "Your wallet has to say yes there."), h("p.note", {}, "If you stop here, nothing is lost: this phone's key works until your wallet takes over."));
      while (steps.open()) {
        await rest();
        if ((await chain.keys([mine]).catch(() => []))[0]?.own === false) return yours(chain, steps, mine);
      }
    }))),
    h("p.note", {}, "Afterwards this browser can't play as this account any more. If you are in the middle of a hunt, finish that first."));
}

/** On the computer with the wallet: shows a code to the phone, and waits for its account. */
export const takeIn = (chain: Chain) => stepped<true>("Take in a guest account", async (steps) => {
  const to = wallet()!, { toDataURL } = await import("qrcode"), src = await toDataURL(pageUrl(`keep/${to}`), { margin: 1, width: 420 });
  const waiting = () => steps.say(
    h("p", {}, "Scan this with the phone you played on. Use the same browser as before."),
    h("img.carry", { src, alt: "A code holding your wallet's address" }),
    h("p", { role: "status" }, h("span.pending", {}, "Waiting for your phone")),
    h("p.note", {}, `The code holds the address of your wallet, ${short(to)}, and nothing secret. This page finds your account by asking Stellar which accounts your wallet can sign for.`));
  waiting();
  while (steps.open()) {
    const ready = (await chain.heldBy(to).catch(() => [])).find((a) => a.keys.own && a.keys.others.length === 1);
    if (ready && steps.open()) return finish(chain, steps, to, ready.address);
    await rest();
  }
});
