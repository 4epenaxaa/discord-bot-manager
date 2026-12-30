import { join } from "node:path";
import { readFile, writeFile, mkdtemp, rm, rename } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import type { Policy, UpdateState } from "../shared/github";
import { checkUpdate } from "./update";
import { publicKey } from "./updateKey";

export function normalize(p: Policy): Policy {
  const repo = p.repo
    .trim()
    .replace(/^https:\/\/github\.com\//i, "")
    .replace(/\/$/, "")
    .replace(/\.git$/, "");
  if (
    repo &&
    !/^[a-z0-9][a-z0-9-]{0,38}\/(?!\.{1,2}$)[a-z0-9_.-]{1,100}$/i.test(repo)
  )
    throw Error(
      "Укажите github.com в формате https://github.com/владелец/проект.",
    );
  return {
    repo,
    auto: p.auto === true,
    download: p.download === true,
    exit: p.exit === true,
    vps: p.vps === true,
  };
}
export async function policy(root: string): Promise<Policy> {
  try {
    return normalize(
      JSON.parse(await readFile(join(root, "github33.json"), "utf8")),
    );
  } catch (error) {
    const repo =
      (error as NodeJS.ErrnoException).code === "ENOENT"
        ? "4epenaxaa/discord-bot-manager"
        : "";
    return { repo, auto: true, download: true, exit: false, vps: false };
  }
}
export function eligible(v: string | undefined, current: string) {
  return (
    !!v &&
    /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(v) &&
    v.localeCompare(current, "en", { numeric: true }) < 0
  );
}
async function* bytes(
  url: string,
  max: number,
  signal: AbortSignal,
  get: typeof fetch,
) {
  for (let i = 0; i < 5; i++) {
    signal.throwIfAborted();
    const u = new URL(url);
    if (
      u.protocol !== "https:" ||
      u.port ||
      u.username ||
      u.password ||
      ![
        "github.com",
        "api.github.com",
        "release-assets.githubusercontent.com",
        "objects.githubusercontent.com",
        "github-releases.githubusercontent.com",
      ].includes(u.hostname)
    )
      throw Error("redirect");
    const res = await get(u, {
      redirect: "manual",
      signal,
      headers: { "User-Agent": "Discord-Bot-Manager" },
    });
    signal.throwIfAborted();
    if (res.status !== 200 || !res.body) {
      await res.body?.cancel();
      const next = res.headers.get("location");
      if (next && [301, 302, 303, 307, 308].includes(res.status)) {
        url = new URL(next, u).href;
        continue;
      }
      throw Error("HTTP " + res.status);
    }
    let size = 0;
    for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += part.length;
      if (size > max) throw Error("size");
      yield part;
    }
    if (!size) throw Error("empty");
    return;
  }
  throw Error("redirect");
}
export class Releases {
  state: UpdateState;
  file = "";
  private stop?: AbortController;
  constructor(
    private root: string,
    private current: string,
    p: Policy,
    private get = fetch,
    private key = publicKey,
  ) {
    this.state = {
      policy: normalize(p),
      busy: false,
      message: "",
      latest: "",
      ready: "",
    };
  }
  async run(action: string, p?: Policy) {
    const s = this.state;
    if (action === "cancel") this.stop?.abort();
    if (s.busy || !["save", "check", "download"].includes(action)) return s;
    s.busy = true;
    const ctrl = (this.stop = new AbortController());
    let dir = "";
    try {
      if (action === "save") {
        const value = normalize(p!);
        const dest = join(this.root, "github33.json");
        await writeFile(dest + ".tmp", JSON.stringify(value));
        await rename(dest + ".tmp", dest);
        if (value.repo !== s.policy.repo) {
          s.ready = s.latest = "";
          if (this.file)
            await rm(join(this.file, ".."), {
              recursive: true,
              force: true,
            }).catch(() => {});
          this.file = "";
        }
        s.policy = value;
        s.message = "Настройки обновлений сохранены.";
        return s;
      }
      const { repo, download } = s.policy;
      if (!repo) {
        s.message = "Источник обновлений не задан.";
        return s;
      }
      s.message = "Проверяем GitHub…";
      const signal = (ms: number) =>
        AbortSignal.any([ctrl.signal, AbortSignal.timeout(ms)]);
      const chunks: Uint8Array[] = [];
      for await (const chunk of bytes(
        "https://api.github.com/repos/" + repo + "/releases/latest",
        1048576,
        signal(20000),
        this.get,
      ))
        chunks.push(chunk);
      const release = JSON.parse(Buffer.concat(chunks).toString());
      const tag = release.tag_name;
      if (
        typeof tag !== "string" ||
        !/^v?\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(tag) ||
        release.draft !== false ||
        release.prerelease !== false
      )
        throw Error("release");
      const v = tag.replace(/^v/, "");
      s.latest = eligible(this.current, v) ? v : "";
      if (s.ready && s.ready !== s.latest) {
        s.ready = "";
        await rm(join(this.file, ".."), { recursive: true, force: true });
        this.file = "";
      }
      if (!s.latest) {
        s.message = "Установлена актуальная версия.";
        return s;
      }
      if (s.ready) {
        s.message = "Обновление " + v + " готово.";
        return s;
      }
      if (!download && action !== "download") {
        s.message = "Доступна версия " + v;
        return s;
      }
      dir = await mkdtemp(join(this.root, "dbm-fetch-"));
      const file = join(dir, "Setup.exe");
      for (const suffix of [".sig", ""]) {
        const name = "DBM-Setup-" + v + ".exe" + suffix;
        const size = release.assets.find(
          (a: { name: string }) => a.name === name,
        )?.size;
        if (
          !Number.isSafeInteger(size) ||
          size <= 0 ||
          size > (suffix ? 1024 : 800 * 1024 * 1024)
        )
          throw Error("asset");
        const url =
          "https://github.com/" +
          repo +
          "/releases/download/" +
          tag +
          "/" +
          name;
        let total = 0;
        async function* progress(input: AsyncIterable<Uint8Array>) {
          for await (const part of input) {
            total += part.length;
            s.message =
              "Загрузка " + v + " · " + Math.floor((total * 100) / size) + " %";
            yield part;
          }
        }
        await pipeline(
          progress(bytes(url, size, signal(900000), this.get)),
          createWriteStream(file + suffix, { flags: "wx" }),
        );
        if (total !== size) throw Error("size");
      }
      s.message = "Проверяем подпись…";
      if (
        (await checkUpdate(file, file + ".sig", this.current, this.key)) !== v
      )
        throw Error("signature");
      ctrl.signal.throwIfAborted();
      this.file = file;
      dir = "";
      s.ready = v;
      s.message = "Обновление " + v + " готово к установке.";
    } catch (e) {
      // A removed release must not install on exit after a 404.
      if (
        !dir &&
        e instanceof Error &&
        e.message === "HTTP 404" &&
        !ctrl.signal.aborted
      ) {
        const old = this.file;
        this.file = s.ready = s.latest = "";
        if (old)
          await rm(join(old, ".."), { recursive: true, force: true }).catch(
            () => {},
          );
      }
      s.message = ctrl.signal.aborted
        ? "Загрузка отменена."
        : action === "save"
          ? "Проверьте адрес репозитория и доступ к настройкам."
          : String(e).includes("HTTP 404")
            ? "Репозиторий или стабильный релиз не найден."
            : dir
              ? "Не удалось загрузить или проверить подписанный пакет."
              : "Не удалось проверить релиз. Проверьте сеть и адрес GitHub.";
    } finally {
      if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
      s.busy = false;
      this.stop = undefined;
    }
    return s;
  }
}
