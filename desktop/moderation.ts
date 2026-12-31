import { shortcutGroup, syncShortcuts } from "./shortcuts";
import {
  textMute,
  expireTextMutes,
  setupMuteChannel,
  voiceMute,
} from "./mutes";
import { onCommandGuild } from "./commandGuild";
import { syncOptions } from "./syncOptions";
import { listen, outcome } from "./interaction";
import {
  syncInfo,
  historyText,
  userCard,
  canView,
  allowed,
  rightFor,
} from "./memberInfo";
import { checkRaid, activate } from "./raid";
import { punish } from "./punishments";
import { validateOptions, type MemberAction } from "../shared/moderation";
import {
  ChatInputCommandInteraction,
  Client,
  Events,
  Guild,
  MessageFlags,
  PermissionFlagsBits as P,
  SlashCommandBuilder,
} from "discord.js";
import { randomUUID } from "node:crypto";
import type { History, Scope } from "./history";
import type { Policy } from "../shared/bot";

export const actions = {
  raid: ["Переключить защиту от рейда", P.ManageGuild],
  mute: ["Запретить отправку сообщений", P.ModerateMembers],
  unmute: ["Снять текстовый мут", P.ModerateMembers],
  voicemute: ["Отключить микрофон", P.MuteMembers],
  voiceunmute: ["Снять голосовой мут", P.MuteMembers],
  untimeout: ["Снять тайм-аут", P.ModerateMembers],
  unwarn: ["Снять предупреждение по номеру", P.ModerateMembers],
  clearwarns: ["Снять все предупреждения", P.ModerateMembers],
  warnings: ["Активные предупреждения", P.ModerateMembers],
  history: ["Последние действия", P.ModerateMembers],
  unban: ["Снять бан по ID", P.BanMembers],
  slowmode: ["Медленный режим", P.ManageChannels],
  lock: ["Запретить отправку для @everyone", P.ManageRoles],
  unlock: ["Восстановить отправку для @everyone", P.ManageRoles],
  warn: ["Выдать предупреждение", P.ModerateMembers],
  timeout: ["Ограничить общение на время", P.ModerateMembers],
  kick: ["Исключить участника", P.KickMembers],
  ban: ["Заблокировать участника", P.BanMembers],
  clear: ["Удалить последние сообщения в канале", P.ManageMessages],
} as const;
const description = "Модерация · Discord Bot Manager";
export const definition = new SlashCommandBuilder()
  .setName("mod")
  .setDescription(description)
  .setDefaultMemberPermissions(0n);
for (const [name, [label]] of Object.entries(actions)) {
  definition.addSubcommand((sub) => {
    sub.setName(name).setDescription(label);
    if (name === "raid")
      sub.addBooleanOption((o) =>
        o
          .setName("включить")
          .setDescription("Включить временную защиту")
          .setRequired(true),
      );
    else if (name === "clear")
      sub.addIntegerOption((o) =>
        o
          .setName("количество")
          .setDescription("Количество сообщений")
          .setRequired(true)
          .setMinValue(1)
          .setMaxValue(100),
      );
    else if (name === "slowmode")
      sub.addIntegerOption((o) =>
        o
          .setName("секунды")
          .setDescription("От 0 до 21600 секунд")
          .setMinValue(0)
          .setMaxValue(21600)
          .setRequired(true),
      );
    else if (name === "unban")
      sub.addStringOption((o) =>
        o.setName("id").setDescription("ID пользователя").setRequired(true),
      );
    else if (name !== "lock" && name !== "unlock")
      sub.addUserOption((o) =>
        o
          .setName("участник")
          .setDescription("Участник сервера")
          .setRequired(true),
      );
    if (name === "unwarn")
      sub.addStringOption((o) =>
        o
          .setName("номер")
          .setDescription("Номер из /mod warnings")
          .setRequired(true),
      );
    if (name === "mute" || name === "timeout" || name === "ban")
      sub.addIntegerOption((o) =>
        o
          .setName("минуты")
          .setDescription(
            name !== "timeout"
              ? "Минуты. Без значения — навсегда"
              : "Длительность в минутах",
          )
          .setMinValue(1)
          .setMaxValue(40320)
          .setRequired(name === "timeout"),
      );
    sub.addStringOption((o) =>
      o
        .setName("причина")
        .setDescription("Причина (необязательно)")
        .setRequired(false)
        .setMaxLength(200),
    );
    return sub;
  });
}

export async function syncCommand(guild: Guild, enabled: boolean) {
  const commands = await guild.commands.fetch();
  const existing = commands.find((c) => c.type === 1 && c.name === "mod");
  if (existing && existing.description !== description)
    throw Error(
      "Имя /mod занято другой командой. Она оставлена без изменений.",
    );
  if (enabled && !existing) await guild.commands.create(definition);
  if (!enabled && existing) await existing.delete();

  if (enabled && existing)
    await syncOptions(existing, definition.toJSON().options);
  await syncShortcuts(
    guild.commands,
    commands.values(),
    definition,
    enabled,
    (n) => actions[n as keyof typeof actions][1],
  );
}
export async function configure(guild: Guild, scope: Scope, next: Policy) {
  if (
    ![7, 30, 90, 365].includes(next.days) ||
    typeof next.enabled !== "boolean" ||
    typeof next.auto !== "boolean"
  )
    throw Error("Некорректные настройки");
  validateOptions(next, next.days);
  checkRaid(guild, next.raid);
  const previous = scope.policy();
  if (next.enabled || previous.enabled) {
    await syncCommand(guild, next.enabled);
    await syncInfo(guild, next.enabled);
  }
  if (
    previous.raid?.enabled &&
    !next.raid?.enabled &&
    Number(scope.state("raid") ?? 0) > Date.now()
  )
    await activate(guild, scope, false, "Приложение");
  scope.configure(next);
  scope.record({
    action: "settings",
    event: randomUUID(),
    actor: "Приложение",
    target: guild.name,
    reason:
      (next.enabled ? "Включено" : "Выключено") +
      " · Автотайм-аут " +
      (next.auto ? "вкл" : "выкл") +
      " · " +
      next.days +
      " дн. · Аудит Discord " +
      (next.audit ? "вкл" : "выкл"),
    created: Date.now(),
  });
}

export function higherRole(
  owner: boolean,
  rank: number,
  targetOwner: boolean,
  self: boolean,
) {
  return !self && !targetOwner && (owner || rank > 0);
}
export const localRecords = new Set([
  "warn",
  "warnings",
  "history",
  "unwarn",
  "clearwarns",
]);
export const permissionNames = new Map<bigint, string>([
  [P.ManageMessages, "Управлять сообщениями"],
  [P.ReadMessageHistory, "Читать историю сообщений"],
  [P.ViewChannel, "Просматривать каналы"],
  [P.MuteMembers, "Отключать микрофон"],
  [P.ModerateMembers, "Модерировать участников"],
  [P.ManageChannels, "Управлять каналами"],
  [P.ManageGuild, "Управлять сервером"],
  [P.ManageRoles, "Управлять ролями"],
  [P.KickMembers, "Исключать участников"],
  [P.BanMembers, "Банить участников"],
]);
export function botRight(action: string, p: bigint) {
  return action === "mute" || action === "unmute" ? P.ManageRoles : p;
}
export function permissionError(
  i: Pick<
    ChatInputCommandInteraction<"cached">,
    "memberPermissions" | "appPermissions"
  >,
  permission: bigint,
  localOnly = false,
  botPermission = permission,
) {
  const missing = [];
  const label = (p: bigint) => "«" + permissionNames.get(p) + "»";
  if (!i.memberPermissions.has(permission))
    missing.push("У вас недостаточно прав: " + label(permission));
  const required =
    permission === P.ManageMessages
      ? [permission, P.ReadMessageHistory, P.ViewChannel]
      : [botPermission];
  const absent = localOnly
    ? []
    : required.filter((p) => !i.appPermissions.has(p));
  if (absent.length)
    missing.push("У бота недостаточно прав: " + absent.map(label).join(", "));
  return missing.length
    ? missing.join("\n") + "\nПроверьте роли и разрешения этого канала."
    : "";
}
export async function applyCommand(
  i: ChatInputCommandInteraction<"cached">,
  scope: Scope,
) {
  const reject = (reason: string) => {
    outcome(i, reason);
    return reason;
  };
  const policy = scope.policy();
  if (!policy.enabled) return reject("Модерация выключена.");
  const action =
    shortcutGroup(i.commandName) === "mod"
      ? i.commandName
      : i.options.getSubcommand();
  if (!Object.hasOwn(actions, action)) return "Неизвестная команда.";
  const permission = actions[action as keyof typeof actions][1];
  if (!allowed(policy, rightFor(action), i.member))
    return "Эта роль не может использовать команду.";
  const denied = permissionError(
    i,
    permission,
    localRecords.has(action),
    botRight(action, permission),
  );
  if (denied) return reject(denied);
  const reason =
    (i.options.getString("причина") ?? i.options.getString("reason"))?.trim() ||
    "Причина не указана";
  const auditReason = "DBM " + i.id + " · " + i.user.id + " · " + reason;
  const entry = {
    action,
    actor: i.user.id,
    reason,
    event: i.id,
    created: Date.now(),
  };
  if (action === "raid")
    return activate(
      i.guild,
      scope,
      i.options.getBoolean("включить", true),
      i.user.id,
    );
  if (action === "clear") {
    const channel = i.channel;
    if (!channel || !("bulkDelete" in channel))
      return reject("Нужен текстовый канал.");
    const count =
      i.options.getInteger("количество") ?? i.options.getInteger("count", true);
    if (count < 1 || count > 100)
      return reject("Допустимо от 1 до 100 сообщений.");
    const messages = await channel.messages.fetch({ limit: count });
    const removed = await channel.bulkDelete(
      messages.filter((m) => !m.pinned),
      true,
    );
    scope.record({
      ...entry,
      target: i.channelId,
      reason: reason + " · удалено: " + removed.size,
    });
    return "Удалено сообщений: " + removed.size;
  }
  if (action === "slowmode" || action === "lock" || action === "unlock") {
    const c = i.channel;
    if (!c || !("permissionOverwrites" in c) || !("setRateLimitPerUser" in c))
      return reject("Нужен обычный текстовый канал.");
    if (action === "slowmode")
      await c.setRateLimitPerUser(
        i.options.getInteger("секунды", true),
        auditReason,
      );
    else {
      const id = "lock:" + c.id;
      const old = scope.state(id);
      const overwrite = c.permissionOverwrites.cache.get(i.guild.id);
      const denied = overwrite?.deny.has(P.SendMessages, false);
      if (action === "lock") {
        if (old || denied) return reject("Отправка уже заблокирована.");
        scope.state(
          id,
          overwrite?.allow.has(P.SendMessages, false) ? "allow" : "inherit",
        );
        try {
          await c.permissionOverwrites.edit(
            i.guild.id,
            { SendMessages: false },
            { reason: auditReason },
          );
        } catch (e) {
          if ((e as { status: number }).status < 500) scope.state(id, null);
          throw e;
        }
      } else {
        if (!old) return reject("Этот канал не закрывался ботом.");
        if (denied)
          await c.permissionOverwrites.edit(
            i.guild.id,
            { SendMessages: old === "allow" ? true : null },
            { reason: auditReason },
          );
        scope.state(id, null);
      }
    }
    scope.record({ ...entry, target: c.id });
    return "Канал обновлён.";
  }
  const user =
    action === "unban"
      ? i.options.getString("id", true).trim()
      : (i.options.getUser("участник") ?? i.options.getUser("user", true)).id;
  if (action === "unban") {
    if (!/^\d{16,22}$/.test(user)) return reject("Введите числовой ID.");
    return punish(i.guild, scope, { action, user, reason }, i.user.id, i.id);
  }
  if (action === "history" || action === "warnings")
    return historyText(scope, user, action === "warnings");
  const target = await i.guild.members.fetch(user);
  if (
    !higherRole(
      i.user.id === i.guild.ownerId,
      i.member.roles.highest.comparePositionTo(target.roles.highest),
      target.id === i.guild.ownerId,
      target.id === i.user.id,
    ) ||
    !target.manageable
  )
    return reject("Недопустимая цель или недостаточно высокая роль.");
  const minutes =
    i.options.getInteger("минуты") ?? i.options.getInteger("minutes");
  if (minutes !== null && (minutes < 1 || minutes > 40320))
    return reject("Недопустимая длительность.");
  if (["mute", "unmute", "voicemute", "voiceunmute"].includes(action)) {
    const result =
      action === "mute" || action === "unmute"
        ? await textMute(
            target,
            scope,
            action === "mute",
            minutes ?? 0,
            auditReason,
          )
        : await voiceMute(
            target,
            i.member,
            action === "voicemute",
            auditReason,
          );
    if (!result.ok) return reject(result.message);
    scope.record({
      ...entry,
      action:
        action === "mute"
          ? "textmute"
          : action === "unmute"
            ? "textunmute"
            : action,
      target: user,
      expires: minutes ? Date.now() + minutes * 60000 : null,
    });
    return result.message;
  }
  return punish(
    i.guild,
    scope,
    {
      action: (action === "untimeout" ? "unmute" : action) as MemberAction,
      user,
      reason,
      minutes: minutes ?? 0,
      event: i.options.getString("номер") ?? undefined,
    },
    i.user.id,
    i.id,
    target,
    false,
    i.channelId,
  );
}

export async function expire(guild: Guild, scope: Scope) {
  for (const item of scope.due()) {
    const ban = await guild.bans
      .fetch({ user: item.target, force: true })
      .catch((e) => {
        if (e.code === 10026) return null;
        throw e;
      });
    if (ban && !ban.reason) throw Error("Не удалось проверить источник бана");
    if (ban?.reason?.startsWith("DBM " + item.event + " · ")) {
      await guild.members.unban(item.target, "Срок временного бана истёк");
      scope.record({
        action: "unban",
        actor: "Бот",
        target: item.target,
        created: Date.now(),
        reason: "Срок истёк",
        event: randomUUID(),
      });
    }
    scope.finish(item.event);
  }
}
export function attachModeration(
  client: Client,
  history: History,
  project: number,
  log: (text: string) => void,
) {
  listen(client, "mod", async (i) => {
    if (
      i.inCachedGuild() &&
      ((i.isChatInputCommand() && i.commandName === "userinfo") ||
        (i.isButton() && i.customId.startsWith("mod:")))
    ) {
      const scope = history.scope(project, i.applicationId, i.guildId);
      if (!scope.policy().enabled) return;
      try {
        await i.deferReply({ flags: MessageFlags.Ephemeral });
        const privateInfo = canView(scope, i.member);
        if (i.isButton()) {
          if (!privateInfo) outcome(i, "Нет доступа к истории");
          const [, kind, id] = i.customId.split(":");
          await i.editReply({
            content: privateInfo
              ? historyText(scope, id, kind === "warnings")
              : "Недостаточно прав.",
            allowedMentions: { parse: [] },
          });
        } else {
          const m = await i.guild.members.fetch(
            i.options.getUser("участник")?.id ?? i.user.id,
          );
          await i.editReply(userCard(scope, m, privateInfo));
        }
      } catch {
        outcome(i, "Карточка недоступна");
        await i.editReply("Карточка недоступна.").catch(() => {});
      }
      return;
    }
    if (
      !i.isChatInputCommand() ||
      !i.inCachedGuild() ||
      (i.commandName !== "mod" && shortcutGroup(i.commandName) !== "mod")
    )
      return;
    try {
      await i.deferReply({ flags: MessageFlags.Ephemeral });

      const reply = await applyCommand(
        i,
        history.scope(project, i.applicationId, i.guildId),
      ).catch(() => {
        outcome(i, "Ошибка модерации");
        return "Ошибка выполнения. Проверьте права и журнал перед повтором.";
      });
      await i.editReply({ content: reply, allowedMentions: { parse: [] } });
    } catch {
      outcome(i, "Ошибка ответа");
      log("Не удалось ответить на /mod");
    }
  });
  client.on(Events.ChannelCreate, (c) => {
    void setupMuteChannel(
      c,
      history.scope(project, c.guild.client.user.id, c.guild.id),
    ).catch(() => log("Проверьте права роли текстового мута · " + c.name));
  });
  let running = false;
  async function tick() {
    if (!client.isReady() || running) return;
    running = true;
    try {
      for (const guild of client.guilds.cache.values()) {
        await expireTextMutes(
          guild,
          history.scope(project, client.user.id, guild.id),
        ).catch(() => log("Не удалось снять текстовый мут · " + guild.name));
        await expire(
          guild,
          history.scope(project, client.user.id, guild.id),
        ).catch(() => log("Ошибка проверки временных банов · " + guild.name));
      }
    } finally {
      running = false;
    }
  }
  client.once(Events.ClientReady, () => void tick());
  const unregister = onCommandGuild(
    client,
    async (guild) => {
      if (
        !history.scope(project, guild.client.user.id, guild.id).policy().enabled
      )
        return;
      await Promise.all([syncCommand(guild, true), syncInfo(guild, true)]);
      log("Команды /mod и /userinfo готовы · " + guild.name);
    },
    log,
    "/mod и /userinfo",
  );
  const timer = setInterval(tick, 30000);
  timer.unref();
  return () => {
    unregister();
    clearInterval(timer);
  };
}
