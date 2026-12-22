// A star system drawn like the contract draws it on a certificate.
import type { System } from "yonder-kit/galaxy";

export function portrait(s: System): SVGSVGElement {
  const y = 60, ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const add = (tag: string, a: Record<string, string | number>) => {
    const el = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(a)) el.setAttribute(k, String(v));
    svg.append(el);
  };
  svg.setAttribute("viewBox", "0 0 400 120");
  svg.setAttribute("preserveAspectRatio", "xMinYMid meet");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `${s.name}: ${s.star.kind}, ${s.planets.length} worlds`);
  svg.classList.add("portrait");
  s.planets.forEach((p, i) => {
    const x = 104 + 36 * i, r = 2.5 + Math.sqrt(p.radiusCE) / 4.2;
    add("circle", { cx: 0, cy: y, r: x, fill: "none", stroke: p.habitable ? "#3ddc84" : "#2a3350", "stroke-width": p.habitable ? 1.6 : 1 });
    add("circle", { cx: x, cy: y, r, fill: p.color });
    if (p.rings) add("ellipse", { cx: x, cy: y, rx: r * 1.9, ry: r / 2, fill: "none", stroke: "#cfd6e6" });
  });
  if (s.belt) {
    const wide = s.planets.findIndex((p) => p.orbitMAU > s.beltMAU);
    add("circle", { cx: 0, cy: y, r: 104 + 36 * wide - 18, fill: "none", stroke: "#8d8175", "stroke-width": 3, "stroke-dasharray": "1 5" });
  }
  if (s.comet) {
    add("path", { d: "M84 14 L138 2 L86 20 Z", fill: "#9fd8ff", opacity: 0.45 });
    add("circle", { cx: 84, cy: 17, r: 3, fill: "#eaf6ff" });
  }
  for (const [r, o] of [[62, 0.15], [52, 0.3], [42, 1]]) add("circle", { cx: 0, cy: y, r, fill: s.star.color, opacity: o });
  return svg;
}
