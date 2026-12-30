import type { GuildMember, Guild } from "discord.js";
import type { Auto, Condition, Referral } from "../shared/people";
import { settings, note } from "./peopleStore";
import { setRole } from "./community";
import type { Scope } from "./history";
import { progress } from "../shared/ranking";
export function activeInvites(s: Scope, id: string) {
  return s.people
    .list<Referral>("ref")
    .filter((x) => x.value.by === id && x.value.active && x.value.counted)
    .length;
}
export function matches(s: Scope, m: GuildMember, c: Condition, now: number) {
  const n = Number(c.value);
  switch (c.kind) {
    case "join":
      return true;
    case "age":
      return now - m.user.createdTimestamp >= n * 86400000;
    case "days":
      return !!m.joinedTimestamp && now - m.joinedTimestamp >= n * 86400000;
    case "level":
      return (
        progress(s.scores.get(m.id)?.xp ?? 0, s.modules().ranking).level >= n
      );
    case "messages":
      return s.people.messages(m.id) >= n;
    case "voice":
      return s.voiceTime.total(m.id) >= 60000 * n;
    case "role":
      return m.roles.cache.has(c.value);
    case "boost":
      return !!m.premiumSince;
    case "invite":
      return s.people.get<Referral>("source", m.id)?.value.code === c.value;
    case "verified":
      return !!s.people.get("verified", m.id);
    case "invites":
      return activeInvites(s, m.id) >= n;
  }
}
export function blocked(s: Scope, m: GuildMember) {
  return (
    m.user.bot ||
    m.pending ||
    m.roles.cache.has(s.policy().raid?.role ?? "") ||
    !!s.people.get("pending", m.id)
  );
}
export function desired(s: Scope, m: GuildMember, r: Auto, now: number) {
  if (!r.when.length || r.exclude.some((id) => m.roles.cache.has(id))) return;
  const test = (c: Condition) => matches(s, m, c, now);
  if (r.any ? r.when.some(test) : r.when.every(test)) return !r.remove;
  if (
    r.reverse &&
    s.people.get<string>("managed", r.id + ":" + m.id)?.value === r.role
  )
    return r.remove;
}
export async function automate(
  s: Scope,
  m: GuildMember,
  now = Date.now(),
  rules = settings(s).rules,
) {
  if (!rules.length || blocked(s, m)) return;
  for (const r of rules) {
    const id = r.id + ":" + m.id,
      add = desired(s, m, r, now),
      db = s.people;
    if (
      add === undefined ||
      m.roles.cache.has(r.role) === add ||
      db.get("lease", m.id + ":" + r.role)
    ) {
      db.remove("delay", id);
      continue;
    }
    if (r.delay) {
      const old = db.get<boolean>("delay", id);
      if (!old || old.value !== add) {
        db.put("delay", id, add, now + r.delay * 1000);
        continue;
      }
      if (old.due > now) continue;
    }
    db.remove("delay", id);
    try {
      await setRole(s, m, r.role, add);
      if (add !== r.remove) db.put("managed", id, r.role);
      else db.remove("managed", id);
      note(
        s,
        m.id,
        (add ? "Автороль выдана · " : "Автороль снята · ") + r.role,
      );
    } catch {
      note(s, m.id, "Не удалось изменить автороль · " + r.role);
    }
  }
}
export async function applyAll(g: Guild, s: Scope) {
  const rules = settings(s).rules;
  if (!rules.length) throw Error("Сохраните правила.");
  const members = await g.members.fetch();
  let n = 0;
  for (const m of members.values()) {
    if (blocked(s, m)) continue;
    s.people.put("watch", m.id, true);
    await automate(s, m, Date.now(), rules);
    n++;
  }
  return "Проверено участников · " + n;
}
