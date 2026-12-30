import {
  SlashCommandBuilder,
  PermissionFlagsBits as P,
  type Guild,
  type GuildMember,
  type Client,
} from "discord.js";
import type { Scope, History } from "./history";
import type { Lease } from "../shared/people";
import { setRole, safeRole } from "./community";
import { note } from "./peopleStore";
import { listen, outcome } from "./interaction";
export const roleCommand = new SlashCommandBuilder()
  .setName("role")
  .setDescription("Управление ролями · DBM")
  .setDefaultMemberPermissions(P.ManageRoles);
for (const [name, label] of Object.entries({
  give: "Выдать роль",
  remove: "Снять роль",
  temp: "Временная роль",
  extend: "Продлить срок",
  list: "Список временных ролей",
}))
  roleCommand.addSubcommand((b) => {
    b.setName(name)
      .setDescription(label)
      .addUserOption((x) =>
        x.setName("участник").setDescription("Участник").setRequired(true),
      );
    if (name !== "list")
      b.addRoleOption((x) =>
        x.setName("роль").setDescription("Роль").setRequired(true),
      );
    if (name === "temp" || name === "extend")
      b.addIntegerOption((x) =>
        x
          .setName("минуты")
          .setDescription("Срок в минутах")
          .setMinValue(1)
          .setMaxValue(525600)
          .setRequired(true),
      );
    if (name === "temp")
      b.addBooleanOption((x) =>
        x.setName("уведомить").setDescription("Сообщить в ЛС об окончании"),
      );
    return b;
  });
const locks = new WeakMap<Guild, Set<string>>();
export async function lease(
  g: Guild,
  s: Scope,
  op: string,
  user: string,
  role: string,
  minutes = 0,
  notify = false,
  actor?: GuildMember,
) {
  const db = s.people,
    key = user + ":" + role,
    held = locks.get(g) ?? new Set<string>();
  locks.set(g, held);
  if (held.has(key)) throw Error("Роль уже обновляется.");
  held.add(key);
  try {
    const current = db.get<Lease>("lease", key);
    if (op === "expire" && (!current || current.due > Date.now())) return;
    if (op === "extend" || op === "temp") {
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 525600)
        throw Error("Укажите срок от 1 минуты до года.");
    }
    const m = await g.members.fetch({ user, force: true }).catch((e) => {
      if (e.code === 10007 && (op === "expire" || op === "remove")) return null;
      throw e;
    });
    if (m) {
      const r = safeRole(g, role);
      if (
        actor &&
        actor.id !== g.ownerId &&
        (actor.roles.highest.comparePositionTo(r) <= 0 ||
          (actor.id !== user &&
            actor.roles.highest.comparePositionTo(m.roles.highest) <= 0))
      )
        throw Error("Проверьте иерархию ролей.");
      if (op === "temp" && (current || m.roles.cache.has(role)))
        throw Error("Роль уже выдана.");
      if (op === "extend" && (!current || current.due <= Date.now()))
        throw Error("Нет действующего срока.");
      if (op === "give" && current)
        throw Error("Сначала снимите временную роль.");
      if (!["expire", "remove", "temp", "extend", "give"].includes(op))
        throw Error("Неизвестная операция");
      const grant = ["temp", "extend", "give"].includes(op);
      if (op === "temp")
        db.put(
          "lease",
          key,
          { user, role, notify },
          Date.now() + minutes * 60000,
        );
      try {
        await setRole(s, m, role, grant);
      } catch (error) {
        if (op === "temp") {
          const fresh = await g.members
            .fetch({ user, force: true })
            .catch(() => undefined);
          if (fresh && !fresh.roles.cache.has(role)) db.remove("lease", key);
        }
        throw error;
      }
      if (op === "extend" && current)
        db.put("lease", key, current.value, current.due + minutes * 60000);
      if (op === "expire" && current?.value.notify)
        await m
          .send({
            content: "Истёк срок роли " + r.name + " на сервере " + g.name,
            allowedMentions: { parse: [] },
          })
          .catch(() => note(s, user, "Личные сообщения недоступны"));
    }
    if (op === "expire" || op === "remove") {
      db.remove("lease", key);
      db.remove("expiryError", key);
    }
    note(
      s,
      user,
      ({
        temp: "Временная роль",
        extend: "Продление",
        remove: "Снятие",
        give: "Выдача",
        expire: "Окончание срока",
      }[op] ?? op) +
        " · " +
        role +
        " · " +
        (actor?.id ?? "Приложение"),
    );
  } finally {
    held.delete(key);
  }
}
export async function expire(g: Guild, s: Scope) {
  for (const { value: x } of s.people.list<Lease>("lease", Date.now()))
    try {
      await lease(g, s, "expire", x.user, x.role);
    } catch {
      if (!g.roles.cache.has(x.role))
        s.people.remove("lease", x.user + ":" + x.role);
      else if (!s.people.get("expiryError", x.user + ":" + x.role)) {
        note(s, x.user, "Не удалось снять роль · " + x.role);
        s.people.put("expiryError", x.user + ":" + x.role, true);
      }
    }
}
export function attachRoles(client: Client, h: History, project: number) {
  listen(client, "role", async (i) => {
    if (
      !i.isChatInputCommand() ||
      !i.inCachedGuild() ||
      i.commandName !== "role"
    )
      return;
    await i.deferReply({ flags: 64 });
    try {
      if (!i.memberPermissions.has(P.ManageRoles))
        throw Error("Нужно управление ролями.");
      const s = h.scope(project, i.applicationId, i.guildId),
        op = i.options.getSubcommand(),
        user = i.options.getUser("участник", true).id;
      if (op === "list") {
        const list = s.people
          .list<Lease>("lease")
          .filter((x) => x.value.user === user)
          .map(
            (x) =>
              "<@&" +
              x.value.role +
              "> · <t:" +
              Math.floor(x.due / 1000) +
              ":R>",
          );
        await i.editReply(
          list.join("\n").slice(0, 1900) || "Временных ролей нет.",
        );
        return;
      }
      await lease(
        i.guild,
        s,
        op,
        user,
        i.options.getRole("роль", true).id,
        i.options.getInteger("минуты") ?? 0,
        !!i.options.getBoolean("уведомить"),
        i.member,
      );
      await i.editReply("Роль обновлена.");
    } catch {
      outcome(i, "Ошибка управления ролями");
      await i.editReply("Проверьте срок, действующую роль, права и иерархию.");
    }
  });
}
