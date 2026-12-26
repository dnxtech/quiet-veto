/** Turns the frames from record.ts into a narrated MP4 and a subtitle file. */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { storyFor } from "./story";

// FFMPEG names another build if the one on PATH does not work. Narration uses the macOS `say` command.
const FFMPEG = process.env.FFMPEG ?? "ffmpeg";
const FFPROBE = FFMPEG.replace(/ffmpeg$/, "ffprobe");
const media = resolve(process.env.MEDIA_DIR ?? fileURLToPath(new URL("out/", import.meta.url)));
const work = join(media, "work");
const { shots, standIn } = JSON.parse(readFileSync(join(work, "state.json"), "utf8")) as {
  shots: Record<string, string[]>;
  standIn?: boolean;
};

const run = (command: string, args: string[]) => execFileSync(command, args, { encoding: "utf8" });
const stamp = (s: number) => new Date(Math.round(s * 1000)).toISOString().slice(11, 23).replace(".", ",");
const quote = (path: string) => `file '${path}'`;

const frames: string[] = [];
const voices: string[] = [];
const subtitles: string[] = [];
let time = 0;
for (const [i, segment] of storyFor(standIn ?? true).entries()) {
  const files = shots[segment.id];
  if (!files?.length) throw new Error(`no frames for segment "${segment.id}"; run record.ts first`);
  const spoken = join(work, `${segment.id}.aiff`);
  run("/usr/bin/say", ["-v", "Samantha", "-r", "172", "-o", spoken, segment.voice]);
  const seconds = Number(run(FFPROBE, ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", spoken]));
  // The pause after each line also keeps the whole above the two-minute minimum.
  const length = Math.max(seconds + 1.3, files.length * 1.6);
  const padded = join(work, `${segment.id}.wav`);
  run(FFMPEG, ["-v", "error", "-y", "-i", spoken, "-af", "apad", "-t", length.toFixed(3), "-ar", "48000", "-ac", "2", padded]);
  voices.push(quote(padded));
  // The last frame of a segment is its result, so it gets the largest share.
  const share = files.length > 1 ? (length * 0.6) / (files.length - 1) : length;
  files.forEach((file, n) => {
    const hold = files.length > 1 && n === files.length - 1 ? length * 0.4 : share;
    frames.push(quote(join(work, file)), `duration ${hold.toFixed(3)}`);
  });
  subtitles.push(`${i + 1}\n${stamp(time)} --> ${stamp(time + length - 0.2)}\n${segment.voice}\n`);
  time += length;
}
frames.push(frames[frames.length - 2]!); // ffmpeg ignores the last duration unless the frame is repeated

const list = (name: string, lines: string[]) => {
  const path = join(work, name);
  writeFileSync(path, lines.join("\n") + "\n");
  return path;
};
const out = join(media, "quiet-veto-demo.mp4");
run(FFMPEG, [
  "-v", "error", "-y",
  "-f", "concat", "-safe", "0", "-i", list("frames.txt", frames),
  "-f", "concat", "-safe", "0", "-i", list("voices.txt", voices),
  "-vf", "scale=1920:1080,fps=30,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "20",
  "-c:a", "aac", "-b:a", "160k", "-t", time.toFixed(3), "-movflags", "+faststart", out,
]);
writeFileSync(join(media, "quiet-veto-demo.srt"), subtitles.join("\n"));
console.log(`${out}: ${Math.floor(time / 60)}m ${Math.round(time % 60)}s`);
if (time < 120 || time > 180) throw new Error("outside the 2 to 3 minute limit");
