// While a wallet waits for its owner's yes, a band says what it is asking, and
// offers a way out if its window is lost.
import { h, patient, raiseCursor } from "./ui.ts";

/** Shows the band until `answer` comes, or until `giveUp` is called from it. */
export async function whileAsking<T>(wallet: string, what: string, answer: Promise<T>, giveUp: () => void): Promise<T> {
  const band = h("div.asking", { role: "status" },
    h("p", {}, h("strong", {}, `${wallet} is asking you to ${what}.`), h("small", {}, "Say yes there to go on. If you can't see its window, click its icon at the top of your browser.")),
    h("button.log__link", { type: "button", onclick: giveUp }, "Cancel"));
  // An open dialog makes the rest of the page deaf, so the band goes inside it.
  (document.querySelector("dialog[open]") ?? document.body).append(band);
  if (band.showPopover) (band.popover = "manual"), band.showPopover(), raiseCursor();
  patient.with++;
  try {
    return await answer;
  } finally {
    patient.with--;
    band.remove();
  }
}
