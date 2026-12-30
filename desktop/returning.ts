import type { GuildMember, PartialGuildMember } from "discord.js";
import type { Memory, Lease } from "../shared/people";
import { eligible, setRole } from "./community";
import type { Scope } from "./history";
import { settings, note } from "./peopleStore";
import { automate } from "./autoRoles";
export function remember(m: GuildMember | PartialGuildMember, s: Scope) {
  const cfg = settings(s),
    opt = cfg.restore,
    db = s.people;
  for (const kind of ["pending", "challenge", "verified", "watch"])
    db.remove(kind, m.id);
  for (const r of cfg.rules) {
    db.remove("delay", r.id + ":" + m.id);
    db.remove("managed", r.id + ":" + m.id);
  }
  if (m.user.bot || m.partial || m.roles.cache.has(s.policy().raid?.role ?? ""))
    return;
  const left = Date.now();
  if (opt.nick || opt.roles) {
    const roles = opt.roles
      ? m.roles.cache
          .filter(
            (r) =>
              eligible(r) &&
              !opt.exclude.includes(r.id) &&
              !db.get("lease", m.id + ":" + r.id) &&
              r.id !== cfg.verify.pending &&
              !cfg.rules.some((a) => a.role === r.id),
          )
          .map((r) => r.id)
      : [];
    db.put(
      "memory",
      m.id,
      { left, roles, nick: opt.nick ? (m.nickname ?? "") : "" },
      left + opt.days * 86400000,
    );
  }
}
export function legacySafe(s: Scope, user: string, id: string) {
  const c = settings(s);
  return (
    !c.restore.roles &&
    !c.restore.exclude.includes(id) &&
    id !== c.verify.pending &&
    !s.people.get("lease", user + ":" + id) &&
    !c.rules.some((r) => r.role === id)
  );
}
export async function resume(m: GuildMember, s: Scope) {
  const db = s.people,
    old = db.get<Memory>("memory", m.id),
    cfg = settings(s),
    opt = cfg.restore,
    now = Date.now();
  if (
    m.pending ||
    m.user.bot ||
    db.get("pending", m.id) ||
    m.roles.cache.has(s.policy().raid?.role ?? "")
  )
    return;
  const restore = async (id: string) => {
    if (!opt.exclude.includes(id) && id !== cfg.verify.pending)
      await setRole(s, m, id, true).catch(() =>
        note(s, m.id, "Пропущена роль · " + id),
      );
  };
  if (old && old.due > now && old.value.left + opt.days * 86400000 > now) {
    if (opt.roles) for (const id of old.value.roles) await restore(id);
    if (opt.nick && old.value.nick && m.manageable)
      await m
        .setNickname(old.value.nick)
        .catch(() => note(s, m.id, "Не удалось вернуть ник"));
    note(s, m.id, "Восстановление при возвращении");
  }
  if (old) db.remove("memory", m.id);
  for (const { value: x, due } of db.list<Lease>("lease"))
    if (x.user === m.id && due > now) await restore(x.role);
  if (cfg.rules.length) {
    db.put("watch", m.id, true);
    await automate(s, m, now, cfg.rules);
  }
}
