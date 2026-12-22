import "@fontsource/jost/300.css";
import "@fontsource/jost/400.css";
import "@fontsource/jost/500.css";
import "./style.css";
import { plain, Refusal } from "./chain.ts";
import { CONTRACT } from "./config.ts";
import { openWorld } from "./live.ts";
import type { World } from "./live.ts";
import { h } from "./ui.ts";

type Page = (root: HTMLElement, world: World, id: number) => Promise<void | (() => void)>;

const PAGES: Record<string, () => Promise<Page>> = {
  "": async () => (await import("./home.ts")).home,
  play: async () => (await import("./play.ts")).play,
  organise: async () => (await import("./organise.ts")).organise,
  run: async () => (await import("./organise.ts")).run,
  screen: async () => (await import("./screen.ts")).screen,
};

const app = document.getElementById("app")!;
let world: Promise<World> | null = null, leave: void | (() => void), visit = 0;

async function show() {
  const mine = ++visit;
  leave?.();
  leave = undefined;
  app.replaceChildren(h("p.loading", {}, "Lighting the stars"));
  const [, name = "", id = ""] = location.hash.split("/");
  const root = h("div.root", { className: `root ${name || "home"}` });
  try {
    const page = await (PAGES[name] ?? PAGES[""])();
    const w = await (world ??= openWorld());
    if (name && PAGES[name] && !w.rehearsal && !CONTRACT) throw new Refusal(0, "Yonder is not on Stellar yet: no contract is set in config.ts.");
    if (mine !== visit) return;
    app.replaceChildren(root);
    if (w.rehearsal) root.append(h("p.rehearsal", {}, "Rehearsal"));
    const done = await page(root, w, Number(id));
    if (mine === visit) leave = done;
    else done?.();
  } catch (e) {
    if (mine !== visit) return;
    world = null;
    app.replaceChildren(h("div.page", {}, h("a.back", { href: "#/" }, "Yonder"), h("p.error", { role: "alert" }, plain(e)), h("button", { onclick: () => void show() }, "Try again")));
  }
}
addEventListener("hashchange", () => void show());
void show();
