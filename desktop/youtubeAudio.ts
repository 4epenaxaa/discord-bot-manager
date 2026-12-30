import { youtubeTunnel } from "./youtubeDns";
import { interfaces } from "./voiceRoute";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { SourceError } from "./sourceError";
const run = promisify(execFile);
const release = "2026.12.12";
const builds: Record<string, [string, string]> = {
  "win32-x64": [
    "yt-dlp.exe",
    "4ecf269cf8d492df9a1e5c8b52658a2b531bb18cb7739045229707fa3d8c76b6",
  ],
  "linux-x64": [
    "yt-dlp_linux",
    "57fb976d662123be366065e364f0f4a8924007c2988c7b1ca3b309201333cc7a",
  ],
  "linux-arm64": [
    "yt-dlp_linux_aarch64",
    "13bfe554bc33a4c476a57f95484ddc3003a67d57381002ce2193005b84cbb81a",
  ],
};
const platform = process.platform + "-" + process.arch;
export async function binary(file?: string) {
  const [name, digest] = builds[platform] || [];
  if (!name) throw Error("Unsupported platform");
  const data = file
    ? await readFile(file)
    : await (async () => {
        const response = await fetch(
          "https://github.com/yt-dlp/yt-dlp/releases/download/" +
            release +
            "/" +
            name,
          { signal: AbortSignal.timeout(60000) },
        );
        if (!response.ok) throw Error("yt-dlp download failed");
        return Buffer.from(await response.arrayBuffer());
      })();
  if (createHash("sha256").update(data).digest("hex") !== digest)
    throw Error("yt-dlp SHA256 mismatch");
  return data;
}
async function prepare() {
  const file = join(__dirname, builds[platform][0]);
  try {
    await binary(file);
    return file;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const data = await binary();
  const dir = await mkdtemp(join(tmpdir(), "dbm-tools-"));
  const target = join(dir, builds[platform][0]);
  await writeFile(target, data, { flag: "wx", mode: 0o700 });
  return target;
}
let ready: Promise<string> | undefined;
import { youtubeSearch } from "./onlineAudio";
import type { Song } from "../shared/music";
export function playlistTarget(raw: string) {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new SourceError("Нужна ссылка на плейлист YouTube.");
  }
  const list = u.searchParams.get("list");
  if (
    u.protocol !== "https:" ||
    ![
      "youtube.com",
      "www.youtube.com",
      "music.youtube.com",
      "m.youtube.com",
      "youtu.be",
    ].includes(u.hostname) ||
    !list ||
    !/^[-\w]{8,100}$/.test(list)
  )
    throw new SourceError("Нужен публичный плейлист YouTube.");
  return "https://www.youtube.com/playlist?list=" + list;
}
export function parseCatalog(output: string) {
  const rows: Song[] = [];
  for (const line of output.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let t;
    try {
      t = JSON.parse(line);
    } catch {
      continue;
    }
    if (
      !t ||
      !/^[-\w]{11}$/.test(t.id ?? "") ||
      !t.title ||
      t.is_live ||
      t.live_status === "is_live" ||
      t.duration > 3600 ||
      t.duration < 0 ||
      typeof t.id !== "string" ||
      ["private", "premium_only", "subscriber_only"].includes(t.availability)
    )
      continue;
    rows.push({
      id: t.id,
      title: String(t.title).slice(0, 100),
      author: String(t.channel || t.uploader || "YouTube").slice(0, 100),
      duration: Number(t.duration) || undefined,
    });
    if (rows.length >= 50) break;
  }
  return rows;
}
export async function catalog(
  query: string,
  playlist: boolean,
  route: string,
  doh: boolean,
) {
  const target = playlist
    ? playlistTarget(query)
    : "ytsearch5:" + youtubeSearch(query).query;
  const r = await extract(
    { catalog: target, limit: playlist ? 50 : 5 },
    AbortSignal.timeout(45000),
    4 * 1024 * 1024,
    route,
    doh,
  );
  if (!Array.isArray(r) || !r.length)
    throw new SourceError(
      "Нет доступных роликов. Проверьте запрос и доступ к YouTube.",
    );
  return r;
}
export async function youtubeAudio(
  link: import("./onlineAudio").Link,
  signal: AbortSignal,
  max: number,
  route = "",
  doh = false,
) {
  const r = await extract(link, signal, max, route, doh);
  if (Array.isArray(r)) throw new SourceError("Нужна аудиодорожка.");
  return r;
}
async function extract(
  link: import("./onlineAudio").Link | { catalog: string; limit: number },
  signal: AbortSignal,
  max: number,
  route = "",
  doh = false,
) {
  const address = route ? interfaces().get(route) : undefined;
  if (route && !address)
    throw new SourceError(
      "Адаптер YouTube отключён. Выберите доступную сеть в разделе «Музыка».",
    );
  const tool = await (ready ??= prepare().catch(() => {
    ready = undefined;
    throw new SourceError(
      "Не удалось подготовить yt-dlp. Проверьте доступ к GitHub и целостность сборки.",
    );
  }));
  signal.throwIfAborted();
  const deno = require.resolve(
    "@deno/" +
      platform +
      (process.platform === "win32" ? "/deno.exe" : "-glibc/deno"),
  );
  const dir = await mkdtemp(join(tmpdir(), "dbm-track-"));
  let tunnel: Awaited<ReturnType<typeof youtubeTunnel>> | undefined;
  try {
    if (doh) tunnel = await youtubeTunnel(address, signal);
    const args = [
      "--ignore-config",
      "--no-plugin-dirs",

      "--no-cache-dir",
      "--no-progress",

      ...(tunnel
        ? ["--proxy", tunnel.url]
        : address
          ? ["--source-address", address]
          : []),
      "--js-runtimes",
      "deno:" + deno,
      "--socket-timeout",
      "12",
      "--retries",
      "1",
      "--extractor-retries",
      "1",
      ...("catalog" in link
        ? [
            "--flat-playlist",
            "--ignore-errors",
            "--dump-json",
            "--skip-download",
            "--playlist-end",
            String(link.limit),
            "--",
            link.catalog,
          ]
        : [
            "--no-playlist",
            "--no-simulate",
            "--max-filesize",
            String(max),
            "--match-filters",
            "!is_live & duration <= 3600",
            "-f",
            "bestaudio[ext=webm][acodec=opus]/bestaudio[ext=m4a]",
            "--print-to-file",
            'before_dl:{"title":%(title)j,"id":%(id)j,"author":%(uploader)j,"duration":%(duration)j}',
            "title.json",
            "-o",
            "-",
            "--",
            "query" in link ? "ytsearch1:" + link.query : link.url,
          ]),
    ];
    const options = {
      cwd: dir,
      windowsHide: true,
      signal,
      maxBuffer: max,
      encoding: "buffer" as const,
      env: {
        SystemRoot: process.env.SystemRoot,
        PATH: process.env.PATH,
        TEMP: dir,
        TMP: dir,
        TMPDIR: dir,
        DENO_DIR: dir,
        DENO_NO_UPDATE_CHECK: "1",
        PYTHONIOENCODING: "utf-8",
      },
    };
    const { stdout, stderr } = await run(tool, args, options).catch((error) => {
      const info = String(error.stderr || "");
      if (
        !tunnel &&
        !address &&
        !signal.aborted &&
        /timed out|connection reset|network is unreachable|10054|10060|connection aborted/i.test(
          info,
        )
      )
        return run(tool, ["--force-ipv4", ...args], options);
      throw error;
    });
    if ("catalog" in link) return parseCatalog(stdout.toString("utf8"));
    if (
      !stdout.length &&
      /larger than max|file is larger|exceeds max/i.test(stderr.toString())
    )
      throw new SourceError(youtubeError(stderr.toString()));
    if (!stdout.length && "query" in link)
      throw new SourceError(
        "Не найден подходящий ролик YouTube. Уточните название или вставьте ссылку.",
      );
    if (!stdout.length)
      throw new SourceError(
        "Нужно доступное видео YouTube до 60 минут и 32 МБ аудио. Эфиры не поддерживаются.",
      );
    const { title, id, author, duration } = JSON.parse(
      (await readFile(join(dir, "title.json"), "utf8"))
        .trim()
        .split(/\r?\n/)
        .at(-1)!,
    );
    if (!/^[a-zA-Z0-9_-]{11}$/.test(id))
      throw new SourceError("Не удалось определить видео YouTube.");
    return {
      url: "https://www.youtube.com/watch?v=" + id,
      title: String(title).slice(0, 100),
      id: String(id),
      duration: Number(duration) || undefined,
      author: String(author ?? "").slice(0, 100),
      data: stdout,
    };
  } catch (e) {
    if (e instanceof SourceError) throw e;
    if (signal.aborted && "catalog" in link)
      throw new SourceError("YouTube не ответил за 45 секунд.");
    if (signal.aborted)
      throw new SourceError(
        "Загрузка YouTube не завершилась за 2 минуты. Проверьте сеть для YouTube.",
      );
    const details = e as { stderr?: Buffer; code?: string };
    throw new SourceError(
      youtubeError(String(details.stderr || ""), details.code),
    );
  } finally {
    tunnel?.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(
      () => {},
    );
  }
}

export function youtubeError(stderr: string, code?: string) {
  stderr = stderr.match(/^ERROR:.*$/gm)?.at(-1) ?? stderr;
  if (/502 DNS Failed/i.test(stderr))
    return "DNS через HTTPS не вернул адрес YouTube. Проверьте сеть или отключите эту опцию.";
  // Only return fixed messages. yt-dlp diagnostics may include signed URLs.
  if (
    code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" ||
    /larger than max|larger than.*max-filesize|file is larger|exceeds max/i.test(
      stderr,
    )
  )
    return "Аудио YouTube превышает лимит 32 МБ.";
  if (
    /name resolution|resolve host|getaddrinfo|name or service not known|nodename nor servname/i.test(
      stderr,
    )
  )
    return "Не удалось определить адрес YouTube. Попробуйте «DNS через HTTPS» в разделе «Музыка».";
  if (/cannot assign requested address|10049|address not valid/i.test(stderr))
    return "Выбранный сетевой адаптер YouTube недоступен. Выберите другой.";
  if (
    /sign in|confirm you.re not a bot|private video|age.restricted/i.test(
      stderr,
    )
  )
    return "YouTube требует входа или подтверждения. Выберите общедоступное видео.";
  if (/HTTP Error 429|too many requests/i.test(stderr))
    return "YouTube ограничил частоту запросов. Попробуйте позже.";
  if (/HTTP Error 403|forbidden/i.test(stderr))
    return "YouTube отказал в доступе к аудио (HTTP 403). Попробуйте другую сеть.";
  if (
    /timed out|timeout|connection reset|connection aborted|10054|10060|network is unreachable|TLS|SSL|connection refused/i.test(
      stderr,
    )
  ) {
    const stage =
      /\[download\] Destination|unable to download video data/i.test(stderr)
        ? "аудиосервером YouTube"
        : "YouTube";
    return (
      "Нет соединения с " +
      stage +
      ". Проверьте сеть для YouTube отдельно от голосового канала."
    );
  }
  if (/requested format|no video formats|no formats/i.test(stderr))
    return "YouTube не предоставил доступную аудиодорожку для этого видео.";
  if (/video unavailable|not available|unavailable video/i.test(stderr))
    return "Ролик YouTube недоступен в этом регионе или удалён.";
  if (/javascript runtime|challenge solving|deno executable/i.test(stderr))
    return "Не удалось обработать страницу YouTube. Проверьте Deno и версию загрузчика.";
  return "Не удалось загрузить видео YouTube. Попробуйте другой ролик или сеть.";
}
