import type { World } from "./live.ts";
import { patch } from "./live.ts";
import { Sky } from "./sky.ts";
import { h } from "./ui.ts";

export async function home(root: HTMLElement, { galaxy }: World) {
  const sector = await patch(galaxy, "yonder", "front page");
  const view = h("div.sky");
  const code = h("input", { type: "text", inputMode: "numeric", pattern: "[0-9]*", placeholder: "Hunt number", ariaLabel: "Hunt number", required: true });
  root.append(
    view,
    h("section.hero", {},
      h("h1", {}, "Yonder"),
      h("p.lead", {}, "Ten minutes. One room. Everyone's first Stellar transaction."),
      h("p", {}, "Hide a prize in a galaxy of 640 billion stars. Your guests scan a code, solve a clue, and race to find it. No wallet, nothing to buy."),
      h("div.row", {}, h("a.button.primary", { href: "#/organise" }, "Organise a hunt")),
      h("form.row", { onsubmit: (e: Event) => (e.preventDefault(), (location.hash = `#/play/${Number(code.value)}`)) }, code, h("button", {}, "Join")),
    ),
    h("p.foot", {}, "Runs on the Stellar test network, where money is free and has no value."),
  );
  const sky = new Sky(view, sector);
  sky.drifting = true;
  sky.fly(sector.centre, 190);
  return () => sky.destroy();
}
