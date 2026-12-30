import { eligible } from "./community";
import {
  Client,
  ApplicationFlagsBitField,
  Partials,
  GatewayIntentBits as Intent,
  ChannelType,
  type Guild,
} from "discord.js";
import type { Modules } from "../shared/modules";
export function portalIntents(flags: number | undefined) {
  const f = ApplicationFlagsBitField.Flags;
  return {
    membersAllowed:
      flags === undefined
        ? undefined
        : !!(flags & (f.GatewayGuildMembers | f.GatewayGuildMembersLimited)),
    contentAllowed:
      flags === undefined
        ? undefined
        : !!(
            flags &
            (f.GatewayMessageContent | f.GatewayMessageContentLimited)
          ),
  };
}
export async function makeClient(token: string, configs: Modules[]) {
  const intents: Intent[] = [Intent.Guilds, Intent.GuildModeration];
  const content = configs.some(
    (c) =>
      c.rules.enabled ||
      (c.journal?.enabled && (c.journal.text || c.journal.files)),
  );
  const members = configs.some(
    ({ community: c, moderation, journal, stats, peopleEnabled }) =>
      peopleEnabled ||
      stats?.enabled ||
      journal?.enabled ||
      moderation?.raid?.enabled ||
      c.welcome ||
      c.farewell ||
      c.initial ||
      c.restore ||
      c.restoreNick,
  );
  if (content || members) {
    const response = await fetch(
      "https://discord.com/api/v10/oauth2/applications/@me",
      {
        headers: { Authorization: "Bot " + token },
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      },
    ).catch(() => null);
    const flags = response?.ok
      ? (await response.json().catch(() => null))?.flags
      : 0;
    const allowed = portalIntents(flags);
    if (members && allowed.membersAllowed) intents.push(Intent.GuildMembers);
    if (content && allowed.contentAllowed) intents.push(Intent.MessageContent);
  }
  intents.push(
    Intent.GuildInvites,
    Intent.GuildExpressions,
    Intent.GuildMessageReactions,
    Intent.GuildMessages,
    Intent.GuildVoiceStates,
  );
  return new Client({
    intents,
    partials: [
      Partials.Message,
      Partials.Reaction,
      Partials.User,
      Partials.GuildMember,
    ],
  });
}
export function choices(g: Guild) {
  return {
    voiceChannels: g.channels.cache
      .filter((c) => c.isVoiceBased())
      .map((c) => ({ id: c.id, name: c.name })),
    channels: g.channels.cache
      .filter(
        (c) =>
          c.type === ChannelType.GuildText ||
          c.type === ChannelType.GuildAnnouncement,
      )
      .map((c) => ({ id: c.id, name: "#" + c.name })),
    roles: g.roles.cache
      .filter((r) => r.id !== g.id)
      .map((r) => ({ id: r.id, name: r.name })),
    ...portalIntents(g.client.application?.flags?.bitfield),
    membersReady: g.client.options.intents.has(Intent.GuildMembers),
    roleHint: !g.members.me?.permissions.has("ManageRoles")
      ? "У бота нет права «Управлять ролями». В Discord откройте настройки сервера → Роли и включите его для роли бота."
      : "Нет доступных ролей. В Discord создайте обычную роль без прав управления и модерации, проверьте её права в каналах и переместите ниже высшей роли бота «" +
        g.members.me.roles.highest.name +
        "».",
    assignable: g.roles.cache
      .filter(eligible)
      .map((r) => ({ id: r.id, name: r.name })),
    contentReady: g.client.options.intents.has(Intent.MessageContent),
  };
}
