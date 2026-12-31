import { creatorId } from "./creator";
import {
  PermissionFlagsBits as P,
  type Guild,
  type GuildMember,
  type GuildChannel,
  type Role,
} from "discord.js";
import { randomUUID } from "node:crypto";
import type { Scope } from "./history";

const key = "textMuteRole";
const busy = new WeakSet<Guild>();
const deny = {
  SendMessages: false,
  SendMessagesInThreads: false,
  CreatePublicThreads: false,
  CreatePrivateThreads: false,
};
const flags =
  P.SendMessages |
  P.SendMessagesInThreads |
  P.CreatePublicThreads |
  P.CreatePrivateThreads;
const fail = (message: string) => ({ ok: false, message });
const success = (message: string) => ({ ok: true, message });

async function restrict(c: GuildChannel, r: Role) {
  const current = c.permissionOverwrites.cache.get(r.id);
  if (current?.deny.has(flags, false)) return;
  await c.permissionOverwrites.edit(r, deny, { reason: "DBM · Текстовый мут" });
}
export async function setupMuteChannel(c: GuildChannel, s: Scope) {
  const id = s.state(key);
  const role = id && c.guild.roles.cache.get(id);
  if (role && role.permissions.bitfield === 0n && role.editable)
    await restrict(c, role);
}

export async function textMute(
  m: GuildMember,
  s: Scope,
  on: boolean,
  minutes: number,
  reason: string,
) {
  if (on && m.id === creatorId)
    return fail("Создатель DBM защищён от наказаний.");
  const g = m.guild;
  if (busy.has(g))
    return fail("Роль мута обновляется. Повторите через несколько секунд.");
  busy.add(g);
  try {
    const id = s.state(key);
    let role = id ? g.roles.cache.get(id) : undefined;
    if (!on) {
      if (!role || !m.roles.cache.has(role.id))
        return fail("Нет текстового мута DBM.");
      await m.roles.remove(role, reason);
      s.people.remove("textMute", m.id);
      return success("Текстовый мут снят.");
    }
    if (m.permissions.has(P.Administrator))
      return fail("Роль мута не действует на администраторов.");
    if (!role) {
      role = await g.roles.create({
        name: "DBM · Текстовый мут",
        permissions: [],
        reason,
      });
      s.state(key, role.id);
    }
    if (!role.editable || role.permissions.bitfield !== 0n)
      return fail(
        "Проверьте положение роли текстового мута и уберите у неё разрешения.",
      );
    const channels = [...g.channels.cache.values()].filter(
      (c) => !c.isThread(),
    );
    for (const c of channels) {
      if (c.permissionOverwrites.cache.get(role.id)?.allow.bitfield)
        return fail(
          "У роли мута есть явные разрешения в канале " +
            c.name +
            ". Уберите их.",
        );
    }
    for (const c of channels.filter((c) => !c.permissionsLocked))
      await restrict(c, role);
    if (!m.roles.cache.has(role.id)) await m.roles.add(role, reason);
    if (minutes)
      s.people.put("textMute", m.id, role.id, Date.now() + minutes * 60000);
    else s.people.remove("textMute", m.id);
    const fresh = await g.members.fetch({ user: m.id, force: true });
    const exceptions = channels
      .filter((c) => c.isTextBased() || c.isThreadOnly())
      .filter((c) => {
        const perms = c.permissionsFor(fresh);
        return (
          perms?.has(P.ViewChannel) &&
          perms.any(P.SendMessages | P.SendMessagesInThreads)
        );
      });
    const suffix = minutes ? " на " + minutes + " мин." : " до снятия.";
    return success(
      "Роль текстового мута выдана" +
        suffix +
        (exceptions.length
          ? " В " +
            exceptions.length +
            " каналах другие разрешения позволяют писать. Проверьте права каналов."
          : ""),
    );
  } catch {
    return fail(
      "Не удалось подтвердить текстовый мут. Проверьте роль участника и права бота на управление ролями в каналах.",
    );
  } finally {
    busy.delete(g);
  }
}

export async function expireTextMutes(g: Guild, s: Scope) {
  if (busy.has(g) || !g.available) return;
  const due = s.people.list<string>("textMute", Date.now(), 25);
  if (!due.length) return;
  busy.add(g);
  let failed = false;
  try {
    for (const item of due) {
      try {
        const role = g.roles.cache.get(item.value);
        if (role && role.id === s.state(key)) {
          const m = await g.members.fetch({ user: item.id, force: true });
          if (m.roles.cache.has(role.id)) {
            await m.roles.remove(role, "Срок текстового мута истёк");
            s.record({
              action: "textunmute",
              event: randomUUID(),
              target: item.id,
              reason: "Срок истёк",
              created: Date.now(),
              actor: "Бот",
            });
          }
        }
        s.people.remove("textMute", item.id);
      } catch (e) {
        if ((e as { code?: number }).code === 10007)
          s.people.remove("textMute", item.id);
        else failed = true;
      }
    }
  } finally {
    busy.delete(g);
  }
  if (failed) throw Error("Не удалось снять текстовый мут.");
}

export async function voiceMute(
  m: GuildMember,
  actor: GuildMember,
  on: boolean,
  reason: string,
) {
  if (on && m.id === creatorId)
    return fail("Создатель DBM защищён от наказаний.");
  const channel = m.voice.channel;
  if (!channel) return fail("Участник должен находиться в голосовом канале.");
  if (
    !channel.permissionsFor(actor).has(P.MuteMembers) ||
    !m.guild.members.me?.permissionsIn(channel).has(P.MuteMembers)
  )
    return fail(
      "В голосовом канале у вас и бота должно быть право отключать микрофон.",
    );
  if (m.voice.serverMute === on)
    return fail(on ? "Микрофон уже отключён." : "Голосовой мут не установлен.");
  await m.voice.setMute(on, reason);
  return success(on ? "Микрофон отключён на сервере." : "Голосовой мут снят.");
}
