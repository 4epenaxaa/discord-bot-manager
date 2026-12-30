import {
  AuditLogEvent as Event,
  Events,
  PermissionFlagsBits,
  type Client,
  type Guild,
  type GuildAuditLogsEntry,
} from "discord.js";
import type { History, Scope } from "./history";

const titles = new Map<number, string>([
  [Event.GuildUpdate, "Изменены настройки сервера"],
  [Event.ChannelCreate, "Создан канал"],
  [Event.ChannelUpdate, "Изменён канал"],
  [Event.ChannelDelete, "Удалён канал"],
  [Event.RoleCreate, "Создана роль"],
  [Event.RoleUpdate, "Изменена роль"],
  [Event.RoleDelete, "Удалена роль"],
  [Event.MemberKick, "Исключение участника"],
  [Event.MemberBanAdd, "Блокировка"],
  [Event.MemberBanRemove, "Снятие бана"],
  [Event.MemberUpdate, "Изменение участника"],
  [Event.MemberRoleUpdate, "Изменение ролей участника"],
  [Event.MessageDelete, "Удаление сообщений"],
  [Event.MessageBulkDelete, "Массовое удаление сообщений"],
  [Event.MessagePin, "Закреплено сообщение"],
  [Event.MessageUnpin, "Сообщение откреплено"],
]);
export const canAudit = (guild: Guild) =>
  !!guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog);
type Entry = Pick<
  GuildAuditLogsEntry,
  "id" | "action" | "createdTimestamp" | "executorId" | "targetId" | "reason"
>;
export function saveEntry(scope: Scope, bot: string, entry: Entry) {
  const { audit, days } = scope.policy();
  if (!audit || entry.createdTimestamp < Date.now() - days * 86400000)
    return false;
  return scope.record({
    event: "discord:" + bot + ":" + entry.id,
    action: "discord",
    actor: entry.executorId ?? "Discord",
    target: entry.targetId ?? "—",
    reason: [
      titles.get(entry.action) ??
        Event[entry.action] ??
        "Событие " + entry.action,
      entry.reason,
    ]
      .filter(Boolean)
      .join(" · "),
    created: entry.createdTimestamp,
  });
}
export function attachAudit(
  client: Client,
  history: History,
  project: number,
  log: (s: string) => void,
) {
  client.on(Events.GuildAuditLogEntryCreate, (entry, guild) => {
    if (!client.user || !canAudit(guild)) return;
    const bot = client.user.id;
    try {
      saveEntry(history.scope(project, bot, guild.id), bot, entry);
    } catch {
      log("Не удалось записать событие аудита · " + guild.name);
    }
  });
}
export async function importAudit(guild: Guild, scope: Scope, bot: string) {
  if (!scope.policy().audit || !canAudit(guild))
    throw Error(
      "Включите аудит и предоставьте боту право «Просматривать журнал аудита».",
    );
  const response = await guild.fetchAuditLogs({ limit: 50 }).catch(() => {
    throw Error("Discord не вернул журнал. Проверьте права бота и соединение.");
  });
  let count = 0;
  for (const entry of response.entries.values())
    if (saveEntry(scope, bot, entry)) count++;
  return count;
}
