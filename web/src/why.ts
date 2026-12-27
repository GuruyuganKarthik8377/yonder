// "Why Stellar": the parts of Yonder that rest on how Stellar works, each with a transaction to look at.
import { CONTRACT, NETWORK } from "./config.ts";

// On the final contract, on 25 Dec 2026.
const LET_IN = "42c63a5e2c0ab65247319119aa1b2ecaef602e47ba31c5809cd179aad8a32570";
const TOOK_OVER = "6bb76719962f12bae5212a809f66bdb94afc30abb8de163fa135afe00a5db3d9";
const MET = "563cc49e0a3a71fb9c3af104bbea2ac0a120c78e6737ebe03a69838fc3a055c1";
const PAID = "145eee27ea5c45104e2dce38aaded77a7e7e565ca6f837eaa40de0e2800495b1";
const KEPT_STAR = "41213,33836"; // the star of the account that a wallet took over

const see = (path: string, label: string) => `<a class="log__link" href="${NETWORK.explorer}/${path}" target="_blank" rel="noopener">${label} ↗</a>`;
const tx = (hash: string, label: string) => see(`tx/${hash}`, label);

const PARTS: [title: string, text: string, proof: string][] = [
  ["Play as a guest, keep everything",
    "A Stellar account can change its keys. So a newcomer starts in seconds with no wallet, and later hands that same account to their own: same address, same star, new key.",
    `${tx(LET_IN, "A wallet is let in")}${tx(TOOK_OVER, "It takes over")}`],
  ["Two phones meet, with no server between them",
    "On Stellar you can sign a permission before anybody uses it, and it fits in a QR code. One person shows it, the other scans it, and Stellar checks both signatures.",
    tx(MET, "Two stars joined")],
  ["The host can't hold back a prize",
    "The contract holds it before anyone joins, and pays each finder the moment they prove they found the hidden star.",
    tx(PAID, "A prize paid")],
  ["Starlight that has to be renewed",
    "Records on Stellar have a lifetime, and anyone can renew them. A claimed star shines as brightly as its record has life left, and you can relight a stranger's.",
    `<button class="log__link" data-act="warp" data-at="${KEPT_STAR}">Fly to a claimed star</button>`],
  ["A sky that runs on Stellar's clock",
    "Planets move one day with every ledger, about every five seconds. Each shooting star is a real transaction, seconds old.",
    `<button class="log__link" data-act="almanac">See what lines up next</button>`],
];

export const why = () => `<p>Flying around needs no blockchain. The event does: its whole point is a room of newcomers making their first real transactions. Yonder is built around how Stellar works.</p>
  <ol class="why">${PARTS.map(([title, text, proof]) => `<li><h3>${title}</h3><p>${text}</p><p class="why__proof">${proof}</p></li>`).join("")}</ol>
  <p class="note">Everything is on Stellar's test network, where money has no value. One of Yonder's makers handed over the account; scripted test accounts made the meeting and won the prize.</p>
  <div class="log__actions">${see(`contract/${CONTRACT}`, "The contract")}<a class="log__link" href="https://github.com/GuruyuganKarthik8377/yonder#why-stellar" target="_blank" rel="noopener">How each part works ↗</a></div>`;
