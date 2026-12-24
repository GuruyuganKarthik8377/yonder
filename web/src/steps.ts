// A dialog that shows one step at a time, over whatever page is open.
import { plain } from "./chain.ts";
import { h, raiseCursor } from "./ui.ts";

type Part = Node | false | null | undefined;
export interface Steps<T> {
  readonly box: HTMLDialogElement;
  /** Whether it is still open. */
  open(): boolean;
  say(...parts: Part[]): void;
  /** Says what it is waiting for. */
  waiting(text: string, ...more: Part[]): void;
  /** Goes on to a step. If that fails, it says why and offers it again. */
  go(step: () => Promise<void> | void): void;
  button(text: string, onclick: () => void): HTMLElement;
  link(text: string, onclick: () => void): HTMLElement;
  /** Closes it, with a result. */
  done(result: T): void;
}

/** Resolves to its result, or null if it was closed before the end. */
export function stepped<T>(title: string, first: (steps: Steps<T>) => Promise<void> | void): Promise<T | null> {
  return new Promise((resolve) => {
    const body = h("div"), box = h("dialog.log.log--dialog.connect", { ariaLabel: title },
      h("div.m-head", {}, h("h2", {}, title), h("button.m-close", { type: "button", onclick: () => box.close() }, "Close ✕")), body);
    let result: T | null = null;
    box.onclose = () => (box.remove(), resolve(result));
    const steps: Steps<T> = {
      box,
      open: () => box.open,
      say: (...parts) => body.replaceChildren(...parts.filter((p) => p instanceof Node)),
      waiting: (text, ...more) => steps.say(h("p", { role: "status" }, h("span.pending", {}, text)), ...more),
      go: (step) => void (async () => step())().catch((e) => box.open && steps.say(h("p.form-err", { role: "alert" }, plain(e)), h("div.log__actions", {}, steps.button("Try again", () => steps.go(step))))),
      button: (text, onclick) => h("button.contact-button", { type: "button", onclick }, text),
      link: (text, onclick) => h("button.log__link", { type: "button", onclick }, text),
      done: (value) => ((result = value), box.close()),
    };
    document.body.append(box);
    box.showModal();
    raiseCursor();
    steps.go(() => first(steps));
  });
}
