import { legacySafe } from "./returning";
import { settings } from "./peopleStore";
import { listen, outcome } from "./interaction";
import { custom } from "./studioModules";
import { raidGuard } from "./raid";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  Client,
  Events,
  Guild,
  GuildMember,
  MessageFlags,
  Role,
  StringSelectMenuBuilder,
  PermissionFlagsBits as P,
} from "discord.js";
import { randomUUID } from "node:crypto";
import { renderText, symbols, type Community } from "../shared/modules";
import type { History, Scope } from "./history";

const sensitive =
  P.Administrator |
  P.ManageGuild |
  P.ManageRoles |
  P.ManageChannels |
  P.ManageWebhooks |
  P.ManageMessages |
  P.ManageThreads |
  P.ModerateMembers |
  P.KickMembers |
  P.BanMembers |
  P.ManageNicknames |
  P.ViewAuditLog |
  P.ManageEvents |
  P.ManageGuildExpressions |
  P.MuteMembers |
  P.DeafenMembers |
  P.MoveMembers |
  P.MentionEveryone;
export function eligible(role: Role) {
  return (
    role.id !== role.guild.id &&
    !role.managed &&
    role.editable &&
    !role.permissions.any(sensitive) &&
    !role.guild.channels.cache.some(
      (c) =>
        "permissionOverwrites" in c &&
        c.permissionOverwrites.cache.get(role.id)?.allow.any(sensitive),
    )
  );
}
export function safeRole(g: Guild, id: string) {
  const role = g.roles.cache.get(id);
  if (!role || !eligible(role))
    throw Error("Роль недоступна. Проверьте права и позицию роли бота.");
  return role;
}
export function channel(g: Guild, id: string) {
  const c = g.channels.cache.get(id);
  if (
    !c ||
    !(
      c.type === ChannelType.GuildText ||
      c.type === ChannelType.GuildAnnouncement
    ) ||
    !c.permissionsFor(g.members.me!)?.has([P.ViewChannel, P.SendMessages])
  )
    throw Error("Выберите канал, где бот может отправлять сообщения.");
  return c;
}
export function saveCommunity(g: Guild, scope: Scope, c: Community) {
  if (
    !Array.isArray(c.roles) ||
    c.roles.length > 5 ||
    new Set(c.roles).size !== c.roles.length ||
    !["buttons", "menu", "reactions"].includes(c.mode) ||
    [c.welcome, c.farewell].some(
      (x) => typeof x !== "string" || x.length > 1000,
    ) ||
    typeof c.restore !== "boolean" ||
    typeof c.restoreNick !== "boolean"
  )
    throw Error("Проверьте параметры сообщества.");
  if (c.welcome || c.farewell || c.roles.length) channel(g, c.channel);
  for (const id of [...c.roles, c.initial].filter(Boolean)) safeRole(g, id);
  const config = scope.modules();
  const old = config.community;
  const panel =
    old.mode === c.mode &&
    old.channel === c.channel &&
    old.roles.join() === c.roles.join()
      ? old.panel
      : undefined;
  scope.saveModules(
    { ...config, community: { ...c, panel } },
    "Приветствия и роли обновлены",
  );
}
export async function publish(g: Guild, scope: Scope) {
  const config = scope.modules();
  const c = config.community;
  const dest = channel(g, c.channel);
  const roles = c.roles.map((id) => safeRole(g, id));
  if (!roles.length) throw Error("Выберите роли.");
  const reactions = c.mode === "reactions";
  if (
    reactions &&
    !dest
      .permissionsFor(g.members.me!)
      ?.has([P.AddReactions, P.ReadMessageHistory])
  )
    throw Error("Нужны права на добавление реакций и чтение истории.");
  const components = reactions
    ? []
    : c.mode === "menu"
      ? [
          new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
            new StringSelectMenuBuilder()
              .setCustomId("dbm:menu")
              .setPlaceholder("Добавить или снять роль")
              .addOptions(roles.map((r) => ({ label: r.name, value: r.id }))),
          ),
        ]
      : [
          new ActionRowBuilder<ButtonBuilder>().addComponents(
            roles.map((r) =>
              new ButtonBuilder()
                .setStyle(ButtonStyle.Secondary)
                .setCustomId("dbm:" + r.id)
                .setLabel(r.name.slice(0, 80)),
            ),
          ),
        ];
  const content = reactions
    ? "Добавьте реакцию для получения роли. Уберите её для снятия.\n" +
      roles.map((r, i) => symbols[i] + " " + r.name).join("\n")
    : "Выберите роль. Повторный выбор снимает её.";
  const msg = await dest.send({
    content,
    ...custom(g, scope, "roles", c.channel, content),
    components,
    allowedMentions: { parse: [] },
  });
  if (reactions)
    try {
      for (const emoji of symbols.slice(0, roles.length))
        await msg.react(emoji);
    } catch {
      await msg.delete().catch(() => {});
      throw Error("Не удалось добавить реакции. Проверьте права бота.");
    }
  scope.saveModules(
    { ...config, community: { ...c, panel: msg.id } },
    "Опубликована панель ролей",
  );
}
export async function setRole(
  scope: Scope,
  member: GuildMember,
  id: string,
  add?: boolean,
) {
  if (member.pending || member.user.bot) throw Error("Недоступно");
  const role = safeRole(member.guild, id);
  const grant = add ?? !member.roles.cache.has(id);
  if (grant === member.roles.cache.has(id)) return "Роль уже обновлена.";
  if (grant) await member.roles.add(role);
  else await member.roles.remove(role);
  const reason = (grant ? "Выдана роль " : "Снята роль ") + role.name;
  scope.record({
    action: "role",
    event: randomUUID(),
    target: member.id,
    actor: "Бот",
    reason,
    created: Date.now(),
  });
  return reason;
}
export type Hooks = {
  join: (m: GuildMember, s: Scope) => Promise<boolean>;
  leave: (
    m: GuildMember | import("discord.js").PartialGuildMember,
    s: Scope,
  ) => Promise<void>;
};
export function attachCommunity(
  client: Client,
  history: History,
  project: number,
  log: (s: string) => void,
  hooks?: Hooks,
) {
  const scopeFor = (g: Guild) => history.scope(project, g.client.user.id, g.id);
  const report = () =>
    log(
      "Не удалось обновить роль или приветствие. Проверьте настройки и права.",
    );
  const guard = raidGuard(log);
  async function welcome(member: GuildMember) {
    if (member.pending) return;
    if (member.user.bot) {
      await hooks?.join(member, scopeFor(member.guild));
      return;
    }
    const g = member.guild,
      scope = scopeFor(g),
      c = scope.modules().community;
    if (scope.policy().raid?.enabled && (await guard(member, scope))) return;
    if (hooks && scope.state("people17") && (await hooks.join(member, scope)))
      return;
    await legacyWelcome(member, scope, c);
  }
  async function legacyWelcome(
    member: GuildMember,
    scope: Scope,
    c = scope.modules().community,
  ) {
    const g = member.guild;
    const previous = scope.previous(member.id);
    const roles = new Set(
      [
        c.initial,
        ...(c.restore
          ? (previous?.roles.filter((id) => legacySafe(scope, member.id, id)) ??
            [])
          : []),
      ].filter(Boolean),
    );
    for (const id of roles)
      await setRole(scope, member, id, true).catch(report);
    if (
      previous?.nick &&
      c.restoreNick &&
      !settings(scope).restore.nick &&
      member.manageable
    )
      await member.setNickname(previous.nick).catch(report);
    if (previous) scope.forgetMember(member.id);
    if (c.welcome)
      await channel(g, c.channel).send(
        custom(
          g,
          scope,
          "welcome",
          c.channel,
          renderText(c.welcome, member.displayName, g.name, g.memberCount),
          member,
        ) ?? {
          content: renderText(
            c.welcome,
            member.displayName,
            g.name,
            g.memberCount,
          ).slice(0, 2000),
          allowedMentions: { parse: [] },
        },
      );
  }
  client.on(Events.GuildMemberAdd, (m) => void welcome(m).catch(report));
  client.on(Events.GuildMemberUpdate, (old, m) => {
    if (old.pending === true && !m.pending) void welcome(m).catch(report);
  });
  client.on(Events.GuildMemberRemove, async (m) => {
    try {
      if (m.user.bot) return;
      const g = m.guild,
        scope = scopeFor(g),
        c = scope.modules().community;
      if (hooks) void hooks.leave(m, scope).catch(report);
      if (
        !m.partial &&
        (c.restore || c.restoreNick) &&
        !m.roles.cache.has(scope.policy().raid?.role ?? "")
      )
        scope.remember(
          m.id,
          c.restore
            ? m.roles.cache
                .filter((r) => eligible(r) && legacySafe(scope, m.id, r.id))
                .map((r) => r.id)
            : [],
          c.restoreNick ? m.nickname : null,
        );
      if (c.farewell)
        await channel(g, c.channel).send(
          custom(
            g,
            scope,
            "farewell",
            c.channel,
            renderText(c.farewell, m.displayName, g.name, g.memberCount),
            m,
          ) ?? {
            content: renderText(
              c.farewell,
              m.displayName,
              g.name,
              g.memberCount,
            ).slice(0, 2000),
            allowedMentions: { parse: [] },
          },
        );
    } catch {
      report();
    }
  });
  listen(client, "dbm", async (i) => {
    if (
      !(i.isButton() || i.isStringSelectMenu()) ||
      !i.inCachedGuild() ||
      !i.customId.startsWith("dbm:")
    )
      return;
    try {
      await i.deferReply({ flags: MessageFlags.Ephemeral });
      const scope = scopeFor(i.guild),
        c = scope.modules().community;
      const id = i.isButton() ? i.customId.slice(4) : i.values[0];
      if (
        scope.people.get("pending", i.user.id) ||
        scope.people.get("lease", i.user.id + ":" + id) ||
        c.panel !== i.message.id ||
        !c.roles.includes(id)
      ) {
        outcome(i, "Панель устарела");
        await i.editReply("Панель устарела.");
        return;
      }
      await i.editReply({
        content: await setRole(scope, i.member, id),
        allowedMentions: { parse: [] },
      });
    } catch {
      outcome(i, "Ошибка изменения роли");
      if (i.deferred)
        await i
          .editReply("Не удалось изменить роль. Проверьте доступ.")
          .catch(report);
    }
  });
  for (const event of [
    Events.MessageReactionAdd,
    Events.MessageReactionRemove,
  ] as const) {
    client.on(event, async (reaction, user, _details) => {
      try {
        const g = reaction.message.guild;
        if (!g || user.bot || user.id === client.user?.id) return;
        const scope = scopeFor(g),
          c = scope.modules().community;
        if (c.mode !== "reactions" || c.panel !== reaction.message.id) return;
        if (reaction.emoji.id || scope.people.get("pending", user.id)) return;
        const id = c.roles[symbols.indexOf(reaction.emoji.name ?? "")];
        if (id && !scope.people.get("lease", user.id + ":" + id))
          await setRole(
            scope,
            await g.members.fetch(user.id),
            id,
            event === Events.MessageReactionAdd,
          );
      } catch {
        report();
      }
    });
  }
  return legacyWelcome;
}
