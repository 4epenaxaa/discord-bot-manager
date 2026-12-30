import { serviceLink, youtubeSearch } from "./onlineAudio";
import { youtubeAudio } from "./youtubeAudio";
import { spawn } from "node:child_process";
import { lookup } from "node:dns/promises";
import { get } from "node:https";
import { stat, readFile } from "node:fs/promises";
import { basename } from "node:path";
import { publicIP } from "./publicIP";
export { publicIP };
export type Track = import("../shared/music").Song & {
  title: string;
  url: string;
  source?: "youtube";
  local?: boolean;
  diagnostic?: boolean;
};
export const maxAudioBytes = 32 * 1024 * 1024;
export function track(
  source: string,
  local = false,
): Omit<Track, "id"> | import("./onlineAudio").Link {
  let title = basename(source);
  if (!local) {
    if (
      /^[a-z][\w+.-]*:\s/i.test(source.trim()) &&
      !/^(https?|file):/i.test(source.trim())
    )
      return youtubeSearch(source);
    let url: URL;
    try {
      url = new URL(source);
    } catch {
      return youtubeSearch(source);
    }
    if (
      source.length > 2048 ||
      url.protocol !== "https:" ||
      url.port ||
      url.username ||
      url.password ||
      url.hostname.includes(":") ||
      !url.hostname.includes(".")
    )
      throw Error(
        "Нужна публичная HTTPS-ссылка без пароля и нестандартного порта.",
      );
    const link = serviceLink(url);
    if (link) return link;
    title = basename(url.pathname);
  }
  if (!/\.(mp3|wav|flac|ogg|opus)$/i.test(title))
    throw Error(
      "Нужен файл MP3, WAV, FLAC, OGG или Opus. Также можно указать видео YouTube.",
    );
  return { title: title.slice(0, 100), url: source, local };
}

async function remote(url: string, signal: AbortSignal) {
  const { address } = await lookup(new URL(url).hostname, { family: 4 });
  if (!publicIP(address)) throw Error("Нужен публичный адрес.");
  signal.throwIfAborted();
  // Pin the verified address while retaining the original TLS host.
  return new Promise<Buffer>((resolve, reject) => {
    const req = get(
      url,
      {
        signal,
        agent: false,
        family: 4,
        lookup: (_host, _opts, cb) => cb(null, address, 4),
      },
      (res) => {
        res.on("error", reject);
        if (
          res.statusCode !== 200 ||
          !/^(audio\/|application\/(ogg|octet-stream))/i.test(
            res.headers["content-type"] || "",
          ) ||
          Number(res.headers["content-length"]) > maxAudioBytes
        ) {
          res.destroy();
          reject(Error("Недоступный аудиофайл"));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxAudioBytes) res.destroy(Error("Файл слишком большой"));
          else chunks.push(chunk);
        });
        res.on("end", () => resolve(Buffer.concat(chunks)));
      },
    );
    req.on("error", reject);
  });
}
export async function loadAudio(
  t: Track,
  signal: AbortSignal,

  youtubeRoute = "",
  doh = false,
) {
  if (t.diagnostic) return chime();
  const link = track(t.url, t.local);
  if ("id" in link || "query" in link) {
    const result = await youtubeAudio(
      link,
      AbortSignal.any([signal, AbortSignal.timeout(120000)]),

      maxAudioBytes,
      youtubeRoute,
      doh,
    );
    t.title = result.title;
    t.author = result.author;
    t.id = result.id;
    t.duration = result.duration;
    t.url = result.url;
    return result.data;
  }
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(30000)]);
  if (!t.local) return remote(t.url, deadline);
  const info = await stat(t.url);
  if (!info.isFile() || info.size > maxAudioBytes)
    throw Error("Максимум 32 МБ");
  return readFile(t.url, { signal: deadline });
}
export function decode(
  data: Buffer,
  seconds: number,
  normalize = false,
  limit = 3600,
) {
  const win = process.platform === "win32";
  let bin = "ffmpeg";
  try {
    bin =
      process.arch === "x64" && (win || process.platform === "linux")
        ? require.resolve(
            "contence-ffmpeg-" +
              process.platform +
              "-x64/bin/ffmpeg" +
              (win ? ".exe" : ""),
          )
        : "ffmpeg";
  } catch {
    /* Optional binary unavailable. Use the system installation. */
  }
  const child = spawn(
    bin,
    [
      "-nostdin",
      "-v",
      "error",
      "-protocol_whitelist",
      "pipe",
      "-format_whitelist",
      "mp3,wav,flac,ogg,matroska,webm,mov",
      "-i",
      "pipe:0",
      "-ss",
      String(seconds),
      "-vn",
      ...(normalize ? ["-af", "loudnorm=I=-16:LRA=11:TP=-1.5"] : []),
      "-t",
      String(Math.max(1, limit - seconds)),
      "-ac",
      "2",
      "-ar",
      "48000",
      "-f",
      "s16le",
      "pipe:1",
    ],
    { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] },
  );
  child.stdin.on("error", () => {});
  child.stdin.end(data);
  return child;
}

// A quiet two-note chime exercises the same decoder and Opus pipeline as a real file.
export function chime() {
  const rate = 48000;
  const wav = Buffer.alloc(44 + rate * 4);
  wav.write("RIFF");
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 0; i < rate * 2; i++) {
    const t = (i % rate) / rate;
    const envelope = Math.min(1, t * 40) * Math.exp(-4 * t) * (1 - t);
    wav.writeInt16LE(
      Math.round(
        6000 * envelope * Math.sin(2 * Math.PI * (i < rate ? 440 : 660) * t),
      ),
      44 + i * 2,
    );
  }
  return wav;
}
