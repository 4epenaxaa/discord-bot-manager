import type { Guild, GuildMember, GuildBasedChannel } from "discord.js";
import type { Status } from "../shared/bot";
type Entry = NonNullable<Status["directory"]>[number];
function member(m: GuildMember): Entry {
  return {
    id: m.id,
    name: m.displayName,
    hint: "@" + m.user.username,
    avatar: m.displayAvatarURL({ size: 64, extension: "png" }),
  };
}
function channel(c: GuildBasedChannel): Entry {
  return {
    id: c.id,
    name: (c.isVoiceBased() ? "🔊 " : c.type === 4 ? "▸ " : "#") + c.name,
    hint: c.parent?.name,
  };
}
export async function directoryFor(
  g: Guild,
  kind: string,
  query: string,
): Promise<Entry[]> {
  const result: Entry[] = [];
  if (kind === "Имена") {
    for (const id of query.split(",").slice(0, 100)) {
      const m = g.members.cache.get(id),
        r = g.roles.cache.get(id),
        c = g.channels.cache.get(id),
        server = g.client.guilds.cache.get(id);
      if (m) result.push(member(m));
      else if (r) result.push({ id, name: r.name });
      else if (c) result.push(channel(c));
      else if (server) result.push({ id, name: server.name });
    }
    return result;
  }
  const q = query.trim().toLowerCase().slice(0, 128);
  const matches = (name: string, id: string) =>
    name.toLowerCase().includes(q) || id === q;
  if (kind === "Заблокированные") {
    const bans = await g.bans.fetch({ limit: 1000, cache: false });
    for (const { user } of bans.values()) {
      if (matches(user.displayName + " @" + user.username, user.id))
        result.push({
          id: user.id,
          name: user.displayName,
          hint: "@" + user.username,
          avatar: user.displayAvatarURL({ size: 64, extension: "png" }),
        });
      if (result.length === 50) break;
    }
  } else if (kind === "Участники") {
    for (const m of g.members.cache.values()) {
      if (matches(m.displayName + " @" + m.user.username, m.id))
        result.push(member(m));
      if (result.length === 50) break;
    }
    if (q && result.length < 50) {
      const found = await g.members
        .search({ query: q.replace(/^@/, ""), limit: 50 })
        .catch(() => undefined);
      for (const m of found?.values() ?? []) {
        if (!result.some((x) => x.id === m.id)) result.push(member(m));
        if (result.length === 50) break;
      }
    }
  } else if (kind === "Серверы") {
    const invite = query
      .trim()
      .match(
        /^(?:https?:\/\/)?(?:www\.)?(?:discord\.gg\/|discord\.com\/invite\/)([\w-]+)$/i,
      );
    if (invite) {
      const server = (await g.client.fetchInvite(invite[1])).guild;
      if (server) result.push({ id: server.id, name: server.name });
    } else
      for (const server of g.client.guilds.cache.values()) {
        if (matches(server.name, server.id))
          result.push({ id: server.id, name: server.name });
        if (result.length >= 50) break;
      }
  } else if (kind === "Каналы" || kind === "Голосовые") {
    for (const c of g.channels.cache.values()) {
      if (
        (kind !== "Голосовые" || c.isVoiceBased()) &&
        matches("#" + c.name, c.id)
      )
        result.push(channel(c));
      if (result.length >= 50) break;
    }
  } else if (kind === "Роли") {
    for (const r of g.roles.cache.values()) {
      if (matches(r.name, r.id))
        result.push({ id: r.id, name: r.name, color: r.hexColor });
      if (result.length >= 50) break;
    }
  }
  return result;
}
