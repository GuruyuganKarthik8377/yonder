/** The contract's drawing asks for the site's typeface. A picture cannot see the
 *  page's fonts, so this puts them inside it and changes nothing else. */
export async function dressed(src: string): Promise<string> {
  const start = "data:image/svg+xml;base64,";
  if (!src.startsWith(start)) return src;
  const faces = await Promise.all([
    import("@fontsource/jost/files/jost-latin-200-normal.woff2?inline"),
    import("@fontsource/jost/files/jost-latin-300-normal.woff2?inline"),
    import("@fontsource/jost/files/jost-latin-400-normal.woff2?inline"),
  ]);
  const css = faces.map((f, i) => `@font-face{font-family:Jost;font-weight:${(i + 2) * 100};src:url(${f.default})}`).join("");
  return start + btoa(atob(src.slice(start.length)).replace("<defs>", `<defs><style>${css}</style>`));
}

/** The picture as a PNG at three times its size, for posting where SVG isn't taken. */
export async function pngOf(src: string): Promise<Blob> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = 1920;
  c.height = 1200;
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("no picture"))), "image/png"));
}
