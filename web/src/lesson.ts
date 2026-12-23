// "What you just did": a few guesses about the player's own transactions, each
// answered with the real one.
import { tick as click } from "./audio.ts";
import type { Chain, Receipt, Snapshot } from "./chain.ts";
import type { Trail } from "./session.ts";
import { button, link } from "./sheet.ts";
import { h, short, xlm } from "./ui.ts";

interface Card {
  ask: string;
  choices: string[];
  /** Which choice is right. */
  right: number;
  told: string;
  /** Their own proof of it. */
  proof?: (string | HTMLElement)[];
}

function cards(chain: Chain, { hunt }: Snapshot, address: string, star: string | null, met: boolean, did: Trail, wallet: boolean): Card[] {
  const out = (label: string, href: string) => (href ? [" ", h("a", { href, target: "_blank", rel: "noopener" }, label)] : []);
  const cost = (r: Receipt) => (r.fee ? ` and cost ${r.fee.toFixed(r.fee < 0.1 ? 3 : 2)} test XLM` : "");
  const took = (what: string, r?: Receipt) => r && [`${what} took ${r.seconds.toFixed(1)} seconds${cost(r)}.`, ...out("See it on Stellar", chain.link(r))];
  return [
    {
      ask: "Who had to approve your account?", choices: ["Stellar", "Nobody", "Your host"], right: 1,
      told: `Nobody. Your ${wallet ? "wallet" : "browser"} made up a secret key, and whoever holds that key controls the account. Stellar's test faucet ${wallet ? "gives such accounts free test money" : "then put free test money in it"}. On the real network, somebody has to send it a little real money first.`,
      proof: [`Yours is ${short(address)}.`, ...out("Look it up", chain.about(address))],
    },
    {
      ask: "How long does Stellar take to agree on something?", choices: ["Seconds", "About an hour", "Until the next working day"], right: 0,
      told: "Seconds. Joining was a transaction: a request signed with your key. Computers around the world check them and agree on a new page, called a ledger, about every five seconds.",
      proof: took("Your joining", did.join),
    },
    ...(star ? [{
      ask: `Who can take ${star} away from you?`, choices: ["Your host", "The makers of Yonder", "Nobody"], right: 2,
      told: "Nobody. You used a smart contract: a program that lives on Stellar. It checked that the star was free and wrote your account beside it. It has no rule for changing that, and no owner who could add one.",
      proof: took("Your claim", did.settle),
    }, {
      ask: "What is your certificate, to Stellar?", choices: ["A picture on our server", "An email address", "A token in your account"], right: 2,
      told: "A token: a record that belongs to your account, which any app can look up. The contract even draws the picture. This token can never be sold or moved, but others can. Digital dollars are tokens too.",
    }] : []),
    ...(met ? [{
      ask: "Two of you met, but only one sent it. How did the other agree?", choices: ["They signed it beforehand", "They didn't have to", "Your host agreed for them"], right: 0,
      told: "They signed it beforehand. The code was a signed slip: good for one meeting, in this hunt, for a few minutes. The other person added their own signature and sent both. Stellar checked the two before the contract did anything. In the same way an app can act for you on Stellar, but only as far as you signed.",
      proof: did.meet && took("Your meeting", did.meet),
    }] : []),
    ...(hunt.prize > 0n ? [{
      ask: "Who pays the finders?", choices: ["The contract", "Your host, by hand", "A bank"], right: 0,
      told: `The contract. Your host had to lock ${hunt.places > 1 ? `all ${hunt.places} prizes` : "the prize"} of ${xlm(hunt.prize)} in it before anyone could join. The right answer releases one at once, so nobody has to trust the host to pay later.`,
      proof: took("Yours", did.solve),
    }] : []),
  ];
}

/** Runs the lesson inside a sheet. `redraw` shows it afresh; `leave` ends it. */
export function lesson(chain: Chain, live: Snapshot, address: string, star: string | null, met: boolean, did: Trail, wallet: boolean, redraw: () => void, leave: () => void): () => HTMLElement[] {
  const all = cards(chain, live, address, star, met, did, wallet);
  let at = 0, guess: number | null = null, right = 0;
  const answer = (i: number) => {
    click();
    guess = i;
    if (i === all[at].right) right++;
    redraw();
    document.querySelector(".told ~ .row")?.scrollIntoView({ block: "nearest" }); // on a short phone, the way on must not be out of sight
  };
  return () => {
    const steps = h("p.steps", { ariaLabel: `Part ${Math.min(at + 1, all.length)} of ${all.length}` }, ...all.map((_, i) => h("i", { className: i < at ? "done" : i === at ? "now" : "" })));
    if (at === all.length) return [
      steps, h("p.moment", {}, "That is all of it"),
      h("h2", {}, `You guessed ${right} of ${all.length}.`),
      h("p", {}, star ? "An account, a transaction, a smart contract, a token: you used all four today, for real. Most of what people build on Stellar is made from them." : "An account and a transaction: you used both today, for real. Everything people build on Stellar starts with them."),
      h("div.row", {}, h("a.contact-button", { href: "https://developers.stellar.org/docs/build", target: "_blank", rel: "noopener" }, "Build something on Stellar"), h("a", { href: "#/sky" }, "Your sky"), link("Done", leave)),
    ];
    const c = all[at];
    return [
      steps, h("h2", {}, c.ask),
      h("div.guesses", {}, ...c.choices.map((words, i) => h("button", { disabled: guess !== null, className: guess === null ? "" : i === c.right ? "right" : i === guess ? "wrong" : "out", onclick: () => answer(i) }, words))),
      ...(guess === null ? [h("div.row", {}, link("Not now", leave))] : [
        h("p.told", {}, c.told), ...(c.proof ? [h("p.receipt", {}, ...c.proof)] : []),
        h("div.row", {}, button(at + 1 < all.length ? "Next" : "Finish", { onclick: () => (click(), at++, (guess = null), redraw()) })),
      ]),
    ];
  };
}
