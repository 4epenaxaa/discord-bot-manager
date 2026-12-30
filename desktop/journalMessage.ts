import type { Guild, Message, PartialMessage } from "discord.js";
import type { Scope } from "./history";
import { excluded } from "./journal";

export function messageAuthor(m: Message | PartialMessage) {
  return (
    m.member?.displayName ||
    m.author?.displayName ||
    m.author?.globalName ||
    m.author?.username
  );
}

export async function restoreMessage(guild: Guild, scope: Scope, seq: number) {
  const row = scope.journal.missing(seq);
  const id = row?.event.match(/^msg:(\d+)$/)?.[1];
  if (!row || !id) throw Error("Обновите историю сообщений.");
  const channel = guild.channels.cache.get(row.channel);
  if (!channel?.isTextBased()) throw Error("Канал недоступен.");
  function check(roles: string[] = []) {
    const c = scope.modules().journal;
    if (
      !c?.text ||
      excluded(c, {
        ...row!,
        category: "messages",
        kind: "",
        created: Date.now(),
        parent: channel?.parentId ?? undefined,
        roles,
      })
    )
      throw Error("Настройки аудита запрещают восстановление.");
    return c;
  }
  check();
  if (!guild.client.options.intents.has("MessageContent"))
    throw Error("Включите Message Content Intent и перезапустите бота.");
  const m = await channel.messages
    .fetch({ message: id, force: true, cache: false })
    .catch(() => null);
  if (!m || m.author.id !== row.target)
    throw Error("Сообщение удалено или бот не может прочитать историю канала.");
  if (m.editedTimestamp)
    throw Error("Сообщение изменено. Исходный текст недоступен.");
  if (!m.content)
    throw Error(
      "Discord не вернул текст. Возможно, сообщение содержит только вложения.",
    );
  const c = check([...(m.member?.roles.cache.keys() ?? [])]);
  if (c.excludeRoles.length && !m.member)
    throw Error("Невозможно проверить роли автора.");
  if (!scope.journal.restore(c, seq, row.event, messageAuthor(m), m.content))
    throw Error("Запись изменилась. Обновите историю.");
  return "Текст восстановлен.";
}
