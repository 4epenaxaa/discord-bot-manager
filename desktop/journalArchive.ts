import { Events, type Client } from "discord.js";
import type { History } from "./history";
import type { Entry, JournalConfig } from "../shared/journal";

type FileInfo = { name: string; size: number; url: string };
export async function download(file: FileInfo, signal: AbortSignal) {
  const url = new URL(file.url);
  if (
    url.origin !== "https://cdn.discordapp.com" ||
    !url.pathname.startsWith("/attachments/") ||
    url.username ||
    url.password ||
    file.size > 8388608
  )
    throw Error("Вложение недоступно");
  const response = await fetch(url, { signal, redirect: "error" });
  if (!response.ok || !response.body) throw Error("Discord не вернул файл");
  const reader = response.body.getReader(),
    data = Buffer.alloc(file.size);
  let offset = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (offset + value.length > data.length) {
      await reader.cancel();
      throw Error("Размер вложения изменился");
    }
    data.set(value, offset);
    offset += value.length;
  }
  if (offset !== file.size) throw Error("Неполный файл");
  return data;
}
export function archive(
  client: Client,
  history: History,
  project: number,
  log: (s: string) => void,
) {
  const controller = new AbortController();
  const cleanup = () => {
    if (!client.isReady()) return;
    for (const g of client.guilds.cache.values()) {
      try {
        const scope = history.scope(project, client.user.id, g.id);
        const c = scope.modules().journal;
        if (c) scope.journal.cleanup(c);
      } catch {
        log("Не удалось очистить аудит");
      }
    }
  };
  client.once(Events.ClientReady, cleanup);
  const timer = setInterval(cleanup, 3600000);
  timer.unref();
  let active = 0;
  const queue: Array<() => Promise<void>> = [];
  function pump() {
    if (active >= 3 || controller.signal.aborted) return;
    const job = queue.shift();
    if (!job) return;
    active++;
    void job()
      .catch(() => {
        if (!controller.signal.aborted)
          log("Не удалось сохранить вложение аудита");
      })
      .finally(() => {
        active--;
        pump();
      });
  }
  return {
    stop() {
      clearInterval(timer);
      queue.length = 0;
      controller.abort();
    },
    store(guild: string, c: JournalConfig, e: Entry, f?: FileInfo) {
      if (!c.files || !f || !client.user) return;
      if (f.size > Math.min(c.maxMB, 8) * 1048576 || queue.length >= 50) {
        log(
          "Сохранены только сведения о вложении из-за лимита размера или очереди",
        );
        return;
      }
      const scope = history.scope(project, client.user.id, guild);
      queue.push(async () => {
        const data = await download(
          f,
          AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        );
        const latest = scope.modules().journal;
        if (latest && !controller.signal.aborted)
          scope.journal.saveFile(latest, e.event, f.name, data);
      });
      pump();
    },
  };
}
