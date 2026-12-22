// Records the narrator's lines with ElevenLabs into public/voice/. Only missing files are made, so delete a file to redo it.
// The key is read from ELEVENLABS_API_KEY, and is never printed.
//   node scripts/record.mjs --list    what is missing and how many credits it takes
//   node scripts/record.mjs           record it (needs ffmpeg)
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { NAMED, voiceScript } from "../src/narration.ts";
import { universe } from "./universe.mjs";

const VOICES = { george: "JBFqnCBsd6RMkjVDRZzb", lily: "pFZP5JQG7iQjIQuC4Bku", daniel: "onwK4e9ZLuTAKqWW03F9" }; // ElevenLabs' own default voices
// Spelled the way it should sound.
const aloud = (s) => s.replace("640 billion", "Six hundred and forty billion")
  .replace("Giaryy", "Jee-AH-ree").replace("Phabou", "Fahboo").replace("Miyoul", "Meeyool") // invented names: one way to say each
  .replace(/ ([b-i])(?=,| lies)/, (m) => (m === " i" ? " Eye" : m.toUpperCase())); // a planet's letter; "I" would be read as "the First"

const out = fileURLToPath(new URL("../public/voice/", import.meta.url));
const at = await universe();
const todo = voiceScript(NAMED.map(([x, y]) => at(x, y))).filter((l) => !existsSync(`${out}${l.file}.mp3`));
console.log(`${todo.length} to record, about ${todo.reduce((n, l) => n + aloud(l.said).length, 0)} credits`);
if (process.argv.includes("--list")) process.exit(0);

const key = process.env.ELEVENLABS_API_KEY;
if (!key) throw new Error("No ELEVENLABS_API_KEY");

async function record({ file, by, said }) {
  for (let tries = 0; ; tries++) {
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICES[by]}?output_format=mp3_44100_128`, {
      method: "POST",
      headers: { "xi-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({ text: aloud(said), model_id: "eleven_v4", voice_settings: { stability: 0.5, similarity_boost: 0.75 } }),
    });
    if (r.ok) {
      const raw = `${tmpdir()}/${file.replace("/", "-")}.mp3`;
      writeFileSync(raw, Buffer.from(await r.arrayBuffer()));
      mkdirSync(`${out}${by}`, { recursive: true });
      // trim the silence at both ends, then bring every clip to the same loudness
      const trim = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.04,areverse,silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.12,areverse";
      const heard = execFileSync("sh", ["-c", `ffmpeg -hide_banner -i "$1" -af "${trim},volumedetect" -f null - 2>&1`, "sh", raw], { encoding: "utf8" });
      const gain = -20 - Number(heard.match(/mean_volume: (-?[\d.]+)/)[1]);
      execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", raw, "-af", `${trim},volume=${gain}dB,alimiter=limit=0.8:level=0`, "-ac", "1", "-b:a", "64k", `${out}${file}.mp3`]);
      rmSync(raw);
      return;
    }
    const why = (await r.text()).slice(0, 200);
    if (tries > 4 || (r.status !== 429 && r.status < 500)) throw new Error(`${file}: ${r.status} ${why}`);
    await new Promise((go) => setTimeout(go, 2000 * 2 ** tries));
  }
}

let done = 0;
const limit = Number(process.argv[2]) || todo.length; // e.g. "record.mjs 5" for a first few
const jobs = todo.slice(0, limit);
await Promise.all([1, 2, 3].map(async () => {
  for (let l; (l = jobs.shift()); ) await record(l), ++done % 20 || console.log(`${done} recorded`);
}));
console.log(`${done} recorded`);
