import { custom } from "./studioModules";
import type { Client } from "discord.js";
import { channel } from "./community";
import { categories, type Row } from "../shared/journal";
import type { History } from "./history";
import { createHash } from "node:crypto";

type Pending = Row & { destination: string; guild: string };
function safe(s: string) {
  return s.replace(/([\\*_~|>`])/g, "\\$1").replaceAll("@", "@\u200b");
}
export function auditPost(row: Row, includeText: boolean) {
  const fields: { name: string; value: string; inline: boolean }[] = [];
  const add = (name: string, value?: string, inline = false) => {
    if (value?.trim())
      fields.push({ name, value: safe(value).slice(0, 1000), inline });
  };
  add("Исполнитель", row.actor || "Неизвестно", true);
  add("Объект", row.target, true);
  add("Автор сообщения", row.authorName, true);
  add("Канал", row.channel, true);
  add("Роль", row.role, true);
  add("Подробности", row.detail);
  if (includeText) {
    add("До", row.before);
    add(row.before ? "После" : "Содержимое", row.after);
  }
  return {
    embeds: [
      {
        color: row.category === "security" ? 0xe05a65 : 0x9384ff,
        title: row.kind,
        fields,
        timestamp: new Date(row.created).toISOString(),
        footer: { text: categories[row.category] + " · № " + row.seq },
      },
    ],
    allowedMentions: { parse: [] as never[] },
    nonce: createHash("sha256").update(row.event).digest("hex").slice(0, 24),
    enforceNonce: true,
  };
}
export function attachDelivery(
  client: Client,
  history: History,
  project: number,
  log: (s: string) => void,
) {
  let stopped = false,
    busy = false;
  async function deliver() {
    if (stopped || busy || !client.isReady()) return;
    busy = true;
    try {
      const next = history.nextEntry(project, client.user.id) as
        | Pending
        | undefined;
      if (!next) return;
      const scope = history.scope(project, client.user.id, next.guild);
      const c = scope.modules().journal;
      if (!c?.enabled || !next.destination) {
        scope.journal.setDelivery(next.seq, 0);
        return;
      }
      try {
        const guild = client.guilds.cache.get(next.guild);
        if (!guild) throw Error();
        const base = auditPost(next, c.text),
          styled = custom(
            guild,
            scope,
            "audit",
            next.destination,
            [
              next.kind,
              ...base.embeds[0].fields.map((f) => f.name + " · " + f.value),
            ].join("\n"),
          );
        await channel(guild, next.destination).send(
          styled ? { ...styled, nonce: base.nonce, enforceNonce: true } : base,
        );
        scope.journal.setDelivery(next.seq, 0);
      } catch {
        const attempt = next.delivery;
        scope.journal.setDelivery(
          next.seq,
          attempt >= 5 ? -1 : attempt + 1,
          Date.now() + 5000 * 2 ** attempt,
        );
        if (attempt >= 5)
          log(
            "Сообщение аудита № " +
              next.seq +
              " не доставлено. Проверьте канал и права бота.",
          );
      }
    } catch {
      log("Не удалось обработать очередь аудита.");
    } finally {
      busy = false;
    }
  }
  const timer = setInterval(() => void deliver(), 1250);
  timer.unref();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
