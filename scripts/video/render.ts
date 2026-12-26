/**
 * Cuts the demo video. It voices story.ts with Kokoro (a neural voice that runs on this machine), times the
 * animations in stage.html to those lines, adds a soundtrack, and films the stage frame by frame.
 * The app footage comes from record.ts, so run that first.
 *
 * Once: npm install --prefix ../.tools/tts kokoro-js@1.2.1   (the voice model downloads on first use)
 * Env: MEDIA_DIR, FFMPEG, CHROME, TTS_DIR, VOICE (default af_heart), SPEED,
 *      PREVIEW="12,40" to save single frames at those seconds instead of the whole film.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createPublicClient, formatEther, http, parseAbi, type Address, type Hex } from "viem";
import { bscTestnet } from "viem/chains";
import { soundtrack, type Effect, type Voice } from "./sound";
import { SPOKEN, storyFor, type SegmentId } from "./story";

const FPS = 30;
const FFMPEG = process.env.FFMPEG ?? "ffmpeg";
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const root = (path: string) => fileURLToPath(new URL(`../../${path}`, import.meta.url));
const media = resolve(process.env.MEDIA_DIR ?? fileURLToPath(new URL("out/", import.meta.url)));
const work = join(media, "work");
const state = JSON.parse(readFileSync(join(work, "state.json"), "utf8")) as {
  ballots: { who: string; hash: Hex }[];
  blockedId: string;
  allowedId: string;
  standIn?: boolean;
};
const standIn = state.standIn ?? true;
const production = readFileSync(root("web/.env.production"), "utf8");
const setting = (name: string) => production.match(new RegExp(`^${name}=(0x[0-9a-fA-F]{40})$`, "m"))![1]!;

// --- what the chain holds for the two filmed ballots ---

const chain = createPublicClient({ chain: bscTestnet, transport: http("https://bsc-testnet-dataseed.bnbchain.org") });
const ballots = await Promise.all(state.ballots.map(async ({ who, hash }) => {
  const words = (await chain.getTransaction({ hash })).input.slice(10).match(/.{64}/g)!;
  return { who, hash, tokens: formatEther(BigInt(`0x${words[1]}`)), handle: `0x${words[2]}` };
}));

/** The two filmed withdrawals. Each asked for half the treasury. */
const vaultAbi = parseAbi([
  "struct Proposal { address recipient; uint64 votingEnds; uint64 resolvedAt; uint64 threshold; uint64 totalWeight; uint32 ballots; bool closed; uint8 outcome; uint256 amount; uint256 reward; bytes32 tally; bytes32 blocked; string reason; }",
  "function proposal(uint256) view returns (Proposal)",
]);
const [blocked, allowed] = await Promise.all([state.blockedId, state.allowedId].map((id) =>
  chain.readContract({ address: setting("VITE_VAULT") as Address, abi: vaultAbi, functionName: "proposal", args: [BigInt(id)] })));
const tbnb = (wei: bigint) => Number(formatEther(wei)).toLocaleString("en-US", { maximumFractionDigits: 6 });

// --- narration ---

const voiceDir = resolve(process.env.TTS_DIR ?? root(".tools/tts"));
const { KokoroTTS } = await import(pathToFileURL(join(voiceDir, "node_modules/kokoro-js/dist/kokoro.js")).href);
const tts = await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX", { dtype: "fp32", device: "cpu" });

/** One spoken line with the silence at both ends cut off, so subtitles start with the sound. */
async function say(line: string): Promise<{ samples: Float32Array; rate: number }> {
  const text = SPOKEN.reduce((t, [from, to]) => t.replace(from, to), line);
  const { audio, sampling_rate: rate } = await tts.generate(text, {
    voice: process.env.VOICE ?? "af_heart",
    speed: Number(process.env.SPEED ?? 1),
  });
  let from = 0;
  let to = audio.length;
  while (from < to && Math.abs(audio[from]) < 0.008) from++;
  while (to > from && Math.abs(audio[to - 1]) < 0.008) to--;
  return { samples: audio.slice(Math.max(0, from - rate * 0.03), Math.min(audio.length, to + rate * 0.08)), rate };
}

// --- timeline ---

type Cue = { start: number; end: number };
type Beats = Record<string, number>;

/** The moments inside a segment that the picture and the sound share. Times are seconds into the segment. */
const beats: Record<SegmentId, (c: Cue[]) => { at: Beats; sounds: [string, Effect][]; tail: number }> = {
  title: (c) => ({
    at: { team: c[1]!.start, why: c[2]!.start, type: c[3]!.start, fud: c[4]!.start + 1.1, ban: c[4]!.end - 1, erase: c[5]!.start + 0.2, logo: c[6]!.start - 0.25 },
    sounds: [["team", "pop"], ["why", "pop"], ["fud", "pop"], ["ban", "pop"], ["logo", "chime"]],
    tail: 0.9,
  }),
  launch: (c) => ({ at: { coins: c[1]!.start, term: c[2]!.start - 0.1, run: c[3]!.start }, sounds: [["term", "pop"]], tail: 0.6 }),
  request: (c) => ({
    at: { click: c[1]!.end - 0.35, queued: c[1]!.end + 0.25, coin: c[2]!.start, clock: c[3]!.start },
    sounds: [["click", "click"], ["clock", "tick"]],
    tail: 1,
  }),
  object: (c) => ({
    at: { click: c[1]!.end - 0.25, ballot: c[1]!.end + 0.2, seal: c[2]!.start + 2.1, hex: c[2]!.start + 2.4 },
    sounds: [["click", "click"], ["seal", "seal"]],
    tail: 0.8,
  }),
  approve: (c) => ({
    at: { click: c[0]!.end - 0.3, pair: c[0]!.end + 0.3, seal: c[0]!.end + 0.9, ask: c[1]!.start },
    sounds: [["click", "click"], ["seal", "seal"]],
    tail: 0.9,
  }),
  ballots: (c) => ({ at: { open: c[1]!.start, sealed: c[2]!.start + 1.1 }, sounds: [["open", "pop"], ["sealed", "seal"]], tail: 0.9 }),
  close: (c) => ({
    at: { click: c[0]!.end - 0.2, box: c[1]!.start, drop: c[2]!.start + 0.3, compare: c[2]!.start + 2 },
    sounds: [["click", "click"], ["drop", "seal"], ["compare", "pop"]],
    tail: 0.7,
  }),
  blocked: (c) => ({
    at: { key: c[0]!.start + 0.6, stamp: c[1]!.end - 0.5, app: c[2]!.start },
    sounds: [["key", "click"], ["stamp", "stamp"]],
    tail: 1.1,
  }),
  allowed: (c) => ({
    at: { seal: c[0]!.start + 1, stamp: c[1]!.start + 0.15, pay: c[2]!.start, app: c[2]!.start + 2.6 },
    sounds: [["seal", "seal"], ["stamp", "stamp"], ["stamp", "chime"], ["pay", "pop"]],
    tail: 0.9,
  }),
  secrets: (c) => ({
    at: { choice: c[1]!.start, count: c[1]!.start + (c[1]!.end - c[1]!.start) * 0.52, verdict: c[2]!.start, admin: c[3]!.start },
    sounds: [["choice", "pop"], ["count", "pop"], ["verdict", "pop"], ["admin", "pop"]],
    tail: 0.8,
  }),
  limits: (c) => ({
    at: { one: c[1]!.start, two: c[2]!.start, three: c[3]!.start },
    sounds: [["one", "pop"], ["two", "pop"], ["three", "pop"]],
    tail: 0.8,
  }),
  end: (c) => ({
    at: { road: c[0]!.start, logo: c[1]!.start - 0.3, say: c[2]!.start },
    sounds: [["logo", "chime"]],
    tail: 2.4,
  }),
};

/** Splits a line into subtitle chunks and shares its time between the words by their length. */
function subtitles(text: string, start: number, end: number) {
  const words = text.split(" ");
  const weight = words.map((w) => w.length + 2 + (/[.?!:]$|\.\.\.$/.test(w) ? 5 : /,$/.test(w) ? 3 : 0));
  const total = weight.reduce((a, b) => a + b, 0);
  let t = start;
  const timed = words.map((w, i) => {
    const s = t;
    t += ((end - start) * weight[i]!) / total;
    return { w, s, e: t };
  });
  const chunks: (typeof timed)[] = [];
  let current: typeof timed = [];
  for (const [i, word] of timed.entries()) {
    const size = current.reduce((n, x) => n + x.w.length + 1, 0);
    const left = timed.slice(i).reduce((n, x) => n + x.w.length + 1, 0);
    // Break when the line is full, or early at a pause if what is left would overflow it.
    if (current.length && (size + word.w.length > 40 || (size > 20 && size + left > 44 && /[,.?!:]$/.test(current.at(-1)!.w)))) {
      chunks.push(current);
      current = [];
    }
    current.push(word);
  }
  if (current.length) chunks.push(current);
  return chunks.map((c) => ({ start: c[0]!.s, end: c.at(-1)!.e, words: c }));
}

const voices: Voice[] = [];
const events: [number, Effect][] = [];
const captions: ReturnType<typeof subtitles> = [];
const segments: object[] = [];
let time = 0;
for (const segment of storyFor(standIn)) {
  const cues: Cue[] = [];
  let at = 0.35;
  for (const line of segment.lines) {
    const spoken = await say(line);
    const seconds = spoken.samples.length / spoken.rate;
    cues.push({ start: at, end: at + seconds });
    voices.push({ at: time + at, ...spoken });
    captions.push(...subtitles(line, time + at, time + at + seconds));
    at += seconds + 0.22;
  }
  const beat = beats[segment.id](cues);
  const duration = at + beat.tail;
  for (const [name, effect] of beat.sounds) events.push([time + beat.at[name]!, effect]);
  segments.push({ id: segment.id, chapter: segment.chapter, start: time, duration, cues, at: beat.at });
  time += duration;
}
// Released now: the engine crashes if the process is torn down while it is still loaded.
await tts.model.dispose();

// --- the stage ---

const forkLines = readFileSync(root("docs/evidence/fork-launch/run.log"), "utf8")
  .split("\n").filter((line) => /\[fork\]|a fork cannot/.test(line)).map((line) => line.trim());
const data = {
  standIn, segments, captions, ballots, forkLines, duration: time,
  kept: tbnb(blocked!.amount * 2n), paid: tbnb(allowed!.amount),
  vault: setting("VITE_VAULT"), token: setting("VITE_TOKEN"),
  footage: pathToFileURL(work).href + "/",
};

const chrome = spawn(CHROME, [
  "--headless=new", "--remote-debugging-port=9334", `--user-data-dir=${mkdtempSync(join(tmpdir(), "qv-cut-"))}`,
  "--no-first-run", "--no-default-browser-check", "--hide-scrollbars", "--allow-file-access-from-files", "about:blank",
], { stdio: "ignore" });
process.on("exit", () => chrome.kill());

async function pageSocket(): Promise<WebSocket> {
  for (let i = 0; i < 50; i++) {
    try {
      const targets = (await (await fetch("http://127.0.0.1:9334/json/list")).json()) as { type: string; webSocketDebuggerUrl: string }[];
      const page = targets.find((t) => t.type === "page");
      if (page) {
        const socket = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail; });
        return socket;
      }
    } catch { /* Chrome is still starting */ }
    await new Promise((ok) => setTimeout(ok, 200));
  }
  throw new Error("Chrome did not start");
}

const socket = await pageSocket();
let serial = 0;
const waiting = new Map<number, { ok: (value: any) => void; fail: (error: Error) => void }>();
socket.onmessage = (event) => {
  const message = JSON.parse(String(event.data));
  const call = waiting.get(message.id);
  if (!call) return;
  waiting.delete(message.id);
  if (message.error) call.fail(new Error(message.error.message));
  else call.ok(message.result);
};
function cdp(method: string, params: object = {}): Promise<any> {
  const id = ++serial;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((ok, fail) => waiting.set(id, { ok, fail }));
}
async function evaluate(expression: string) {
  const { exceptionDetails } = await cdp("Runtime.evaluate", { expression, awaitPromise: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
}

await cdp("Page.enable");
await cdp("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
await cdp("Page.navigate", { url: new URL("stage.html", import.meta.url).href });
await new Promise((ok) => setTimeout(ok, 1000));
await evaluate(`setup(${JSON.stringify(data)})`);

async function frame(t: number, format: "png" | "jpeg") {
  await evaluate(`render(${t.toFixed(4)})`);
  const { data } = await cdp("Page.captureScreenshot", { format, ...(format === "jpeg" ? { quality: 93 } : {}) });
  return Buffer.from(data, "base64");
}

if (process.env.PREVIEW) {
  const out = join(work, "preview");
  mkdirSync(out, { recursive: true });
  for (const [i, t] of process.env.PREVIEW.split(",").entries()) {
    writeFileSync(join(out, `${String(i + 1).padStart(2, "0")}.png`), await frame(Number(t), "png"));
  }
  console.log(segments.map((s: any) => `${s.id} ${s.start.toFixed(1)}+${s.duration.toFixed(1)}`).join("\n"));
} else {
  await film();
}
socket.close();
chrome.kill();

async function film() {

  const wav = join(work, "soundtrack.wav");
  soundtrack(wav, time, voices, events);
  const out = join(media, "quiet-veto-demo.mp4");
  const encoder = spawn(FFMPEG, [
    "-v", "error", "-y", "-f", "image2pipe", "-framerate", String(FPS), "-i", "-", "-i", wav,
    "-vf", "format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "20",
    "-c:a", "aac", "-b:a", "160k", "-t", time.toFixed(3), "-movflags", "+faststart", out,
  ], { stdio: ["pipe", "inherit", "inherit"] });
  const closed = once(encoder, "close");

  const total = Math.ceil(time * FPS);
  for (let i = 0; i < total; i++) {
    if (!encoder.stdin.write(await frame(i / FPS, "jpeg"))) await once(encoder.stdin, "drain");
    if (i % 450 === 0) console.log(`frame ${i} of ${total}`);
  }
  encoder.stdin.end();
  const [code] = await closed;
  if (code !== 0) throw new Error(`ffmpeg ended with code ${code}`);

  const stamp = (s: number) => new Date(Math.round(s * 1000)).toISOString().slice(11, 23).replace(".", ",");
  writeFileSync(join(media, "quiet-veto-demo.srt"), captions
    .map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(Math.min(c.end + 0.15, captions[i + 1]?.start ?? time))}\n${c.words.map((w) => w.w).join(" ")}\n`)
    .join("\n"));
  console.log(`${out}: ${Math.floor(time / 60)}m ${Math.round(time % 60)}s`);
  if (time < 120 || time > 180) throw new Error("outside the 2 to 3 minute limit");
}
