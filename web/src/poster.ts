// The group's constellation as a picture to keep.
import type { Place, Snapshot } from "./chain.ts";
import { drawing, finders, homes, meetings } from "./crew.ts";
import type { Patch } from "./live.ts";
import { plural } from "./ui.ts";

const W = 1600, H = 1600;

export function poster({ hunt, crew }: Snapshot, { stars, centre, around }: Patch): HTMLCanvasElement {
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d")!;
  [canvas.width, canvas.height] = [W, H];
  g.fillStyle = "#070912";
  g.fillRect(0, 0, W, H);

  // Fit the constellation into the upper part of the page.
  const near = new Set(homes(crew, centre));
  const named = crew.filter((p) => p.home && near.has(p.home)).map((p) => ({ name: p.nickname, place: p.place, ...p.home! }));
  const xs = named.map((p) => p.x), ys = named.map((p) => p.y);
  const [cx, cy] = named.length ? [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2] : [centre.x, centre.y];
  const span = Math.max(40, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  const k = 1060 / span, at = (p: Place): [number, number] => [W / 2 + (p.x - cx) * k, 660 - (p.y - cy) * k];

  // Stars sit on whole numbers; nudging the background ones hides the grid.
  const nudged = (p: Place): [number, number] => {
    const [x, y] = at(p), n = Math.sin(p.x * 12.9898 + p.y * 78.233) * 43758.5453;
    return [x + (n - Math.floor(n) - 0.5) * k, y + (n * 7.13 - Math.floor(n * 7.13) - 0.5) * k];
  };

  const dot = ([x, y]: [number, number], r: number, color: string, alpha: number) => {
    g.globalAlpha = alpha;
    g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fill();
  };
  for (const s of stars) {
    const [x, y] = nudged(s);
    const edge = Math.min(x - 40, W - 40 - x, y - 40, 1300 - y) / 160; // fades out towards the frame
    if (edge > 0) dot([x, y], 3.4 - s.star.cls * 0.35, s.star.color, 0.4 * Math.min(1, edge));
  }
  for (const s of around) {
    const [x, y] = nudged(s), edge = Math.min(x - 40, W - 40 - x, y - 40, 1300 - y) / 160;
    if (edge > 0) dot([x, y], 1.3, "#ffd2a1", 0.36 * Math.min(1, edge));
  }
  const { bright, faint } = drawing(crew, centre), met = meetings(crew).length;
  for (const [lines, color, alpha, width] of [[faint, "#9fb4d8", 0.4, 1.5], [bright, "#ffd479", 0.85, 2.5]] as const) {
    Object.assign(g, { globalAlpha: alpha, strokeStyle: color, lineWidth: width });
    for (const [a, b] of lines) {
      g.beginPath();
      g.moveTo(...at(a));
      g.lineTo(...at(b));
      g.stroke();
    }
  }
  g.textAlign = "center";
  g.font = "300 26px Jost, sans-serif";
  for (const p of named) {
    const [x, y] = at(p);
    dot([x, y], 26, "#ffd479", 0.16);
    dot([x, y], p.place ? 11 : 8, p.place ? "#ffd479" : "#ffffff", 1);
    g.fillStyle = p.place ? "#ffd479" : "#eef1f8";
    g.fillText(p.name, Math.min(W - 150, Math.max(150, x)), y - 22);
  }

  g.globalAlpha = 1;
  g.strokeStyle = "#ffd479";
  g.lineWidth = 2;
  g.strokeRect(36, 36, W - 72, H - 72);
  g.fillStyle = "#070912";
  g.fillRect(40, 1310, W - 80, H - 352 - 1000);
  g.fillStyle = "#eef1f8";
  g.font = "300 68px Jost, sans-serif";
  g.fillText(hunt.title, W / 2, 1400, W - 200);
  const first = finders(crew)[0];
  g.fillStyle = "#aab3c8";
  g.font = "300 32px Jost, sans-serif";
  g.fillText(`A constellation by ${plural(named.length, "explorer")}${met ? ` who met ${plural(met, "time")}` : ""}${first ? `. ${first.nickname} found the hidden star` : ""}`, W / 2, 1460, W - 200);
  g.fillStyle = "#6b7690";
  g.font = "300 24px Jost, sans-serif";
  g.fillText(`${new Date(hunt.startedAt * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })} · Every star claimed on Stellar · Yonder`, W / 2, 1520, W - 200);
  return canvas;
}

export async function savePoster(s: Snapshot, patch: Patch) {
  await document.fonts.load("300 26px Jost");
  const blob = await new Promise<Blob | null>((r) => poster(s, patch).toBlob(r));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob!);
  a.download = `yonder-constellation-${s.hunt.id}.png`;
  a.click();
}
