// Dedicating a star to someone: once, for good, and for everyone to read.
import type { Chain, Receipt } from "./chain.ts";
import { plain } from "./chain.ts";
import type { System } from "yonder-kit/galaxy";
import { account } from "./session.ts";
import { busy, h } from "./ui.ts";
import { allowed, MAX_DEDICATION, tidy } from "./words.ts";

/** A form that dedicates `star`, then calls `done`. */
export function dedication(chain: Chain, star: System, done: (to: string, receipt: Receipt) => void): HTMLElement {
  const input = h("input.f", { maxLength: MAX_DEDICATION, autocomplete: "off", required: true, placeholder: "Amma, who loved the sky" });
  const shown = h("p.dedicated", {}, "\u00a0"), error = h("p.form-err", { role: "alert" });
  const send = h("button.contact-button", {}, "Dedicate it");
  const check = () => {
    const to = tidy(input.value);
    shown.textContent = to ? `${star.name}, dedicated to ${to}` : "\u00a0";
    error.textContent = !to || allowed(to) ? "" : to.length > MAX_DEDICATION ? `That is too long. It can have ${MAX_DEDICATION} letters.` : "The contract can only draw English letters, numbers, spaces and - ' , ! ?";
    return to && allowed(to) ? to : null;
  };
  input.oninput = check;
  const form = h("form.dedicate", {}, h("label.f", {}, h("span", {}, "Dedicated to"), input), shown,
    h("p.note", {}, "It is written on the certificate, on Stellar, for good. Everyone can read it and nobody can change it, so leave out anything private."), error, h("div.row", {}, send));
  form.onsubmit = (e) => {
    e.preventDefault();
    const to = check();
    if (!to) return;
    void busy(send, "Writing it on Stellar", async (say) => done(to, await chain.dedicate(await account(chain, say), star, to)), (why) => (error.textContent = plain(why)));
  };
  return form;
}
