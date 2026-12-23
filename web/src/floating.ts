// A certificate as a card adrift in space: it sways, and tilts under a finger or
// the pointer. The picture on it is the contract's, untouched.
import { h } from "./ui.ts";

const MOST = 22; // degrees

export function floating(src: string, alt: string, color: string): HTMLElement {
  const picture = h("img.cert", { src, alt, draggable: false, decoding: "sync" });
  const card = h("div.adrift__card", {}, h("i.adrift__back", { ariaHidden: "true" }, "Yonder"), picture, h("i.adrift__shine"), h("i.adrift__sweep"));
  const el = h("div.adrift.adrift--blank", {}, h("i.adrift__glow"), h("div.adrift__sway", {}, card));
  const ready = () => el.classList.remove("adrift--blank"); // only now does it fly in
  void picture.decode().then(ready, ready);
  el.style.setProperty("--star", color);
  const lean = (x: number, y: number) => {
    for (const [k, v] of [["--ry", `${x * MOST}deg`], ["--rx", `${-y * MOST}deg`], ["--mx", `${50 + x * 50}%`], ["--my", `${50 + y * 50}%`]]) card.style.setProperty(k, v);
  };
  const level = () => (el.classList.remove("adrift--held"), lean(0, 0));
  el.onpointermove = (e) => {
    const r = el.getBoundingClientRect(), side = (at: number) => Math.max(-1, Math.min(1, at * 2 - 1));
    el.classList.add("adrift--held");
    lean(side((e.clientX - r.left) / r.width), side((e.clientY - r.top) / r.height));
  };
  el.onpointerleave = el.onpointercancel = level;
  el.onpointerup = (e) => e.pointerType !== "mouse" && level();
  return el;
}
