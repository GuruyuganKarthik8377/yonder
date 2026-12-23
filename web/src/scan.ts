// Reads a QR code with the phone's camera, inside the page. The pictures stay in
// the browser: nothing is recorded or sent.
import jsqr from "jsqr";

/** Pixels across the picture that is searched: enough for a code held at arm's length. */
const ACROSS = 640, EVERY = 140;

export interface Scanner {
  view: HTMLVideoElement;
  stop(): void;
}

/** Shows the camera and calls `found` with every code it reads, until stopped. */
export async function scan(found: (text: string) => void): Promise<Scanner> {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } }, audio: false });
  const view = document.createElement("video"), canvas = document.createElement("canvas"), g = canvas.getContext("2d", { willReadFrequently: true })!;
  Object.assign(view, { srcObject: stream, muted: true, playsInline: true, autoplay: true });
  view.setAttribute("aria-label", "What your camera sees");
  const timer = setInterval(() => {
    if (view.paused) void view.play().catch(() => {}); // it pauses whenever the page around it is redrawn
    const { videoWidth: w, videoHeight: h } = view, k = Math.min(1, ACROSS / Math.max(w, h));
    if (!w || document.hidden) return;
    [canvas.width, canvas.height] = [Math.round(w * k), Math.round(h * k)];
    g.drawImage(view, 0, 0, canvas.width, canvas.height);
    const { data, width, height } = g.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsqr(data, width, height, { inversionAttempts: "dontInvert" });
    if (code) found(code.data);
  }, EVERY);
  return { view, stop: () => (clearInterval(timer), stream.getTracks().forEach((t) => t.stop())) };
}
