import { creatorId } from "./creator";
import { randomUUID } from "node:crypto";
import type { Guild, GuildMember } from "discord.js";
import type { Scope } from "./history";
import { channel, eligible } from "./community";
import type { Raid } from "../shared/moderation";

export class JoinWindow {
  private joins = new Map<string, Map<string, number>>();
  hit(guild: string, id: string, r: Raid, now: number) {
    const rows = this.joins.get(guild) ?? new Map<string, number>();
    for (const [key, t] of rows)
      if (t <= now - r.seconds * 1000) rows.delete(key);
    rows.set(id, now);
    this.joins.set(guild, rows);
    if (rows.size < r.count) return false;
    rows.clear();
    return true;
  }
}
export function checkRaid(g: Guild, r?: Raid) {
  if (!r?.enabled) return;
  if (r.channel) channel(g, r.channel);
  if (r.role) {
    const role = g.roles.cache.get(r.role);
    if (!role || !eligible(role)) throw Error("Проверьте роль карантина.");
  }
}
const running = new WeakSet<Guild>();
export async function activate(
  g: Guild,
  scope: Scope,
  on: boolean,
  actor: string,
) {
  const r = scope.policy().raid;
  if (!r?.enabled && on)
    throw Error("Сначала включите защиту и сохраните настройки.");
  if (running.has(g)) throw Error("Защита уже обновляется.");
  running.add(g);
  try {
    const until = on ? Date.now() + r!.minutes * 60000 : 0;
    const old = Number(scope.state("raid") ?? 0);
    if (on && old > Date.now()) return "Защита уже действует.";
    scope.state("raid", on ? String(until) : null);
    let result = on
      ? "Антирейд включён до " + new Date(until).toISOString()
      : "Антирейд выключен";
    const owned = Number(scope.state("pause") ?? 0);
    if ((on && r?.pause) || (!on && owned > Date.now())) {
      try {
        const current =
          (await g.fetch()).incidentsData?.invitesDisabledUntil?.getTime() ?? 0;
        if (on && current <= Date.now()) {
          const response = await g.setIncidentActions({
            invitesDisabledUntil: until,
          });
          scope.state(
            "pause",
            String(response.invitesDisabledUntil?.getTime() ?? until),
          );
          result += " · приглашения приостановлены";
        } else if (!on && current === owned) {
          await g.setIncidentActions({ invitesDisabledUntil: null });
          scope.state("pause", null);
        } else result += " · чужие настройки приглашений сохранены";
      } catch {
        result +=
          " · Discord не подтвердил изменение приглашений, проверьте право управления сервером";
      }
    }
    scope.record({
      event: randomUUID(),
      actor,
      target: g.id,
      action: "raid",
      reason: result,
      created: Date.now(),
    });
    if (r?.channel)
      try {
        await channel(g, r.channel).send({
          content: result,
          allowedMentions: { parse: [] },
        });
      } catch {
        result += " · оповещение не доставлено";
      }
    return result;
  } finally {
    running.delete(g);
  }
}
export function raidGuard(log: (s: string) => void) {
  const joins = new JoinWindow();
  return async (m: GuildMember, scope: Scope) => {
    const r = scope.policy().raid;
    if (m.id === creatorId || m.user.bot || !r?.enabled) return false;
    const now = Date.now();
    if (Number(scope.state("raid") ?? 0) <= now) {
      if (joins.hit(m.guild.id, m.id, r, now))
        void activate(m.guild, scope, true, "Антирейд")
          .then(log)
          .catch(() => log("Ошибка включения защиты"));
    }
    const young = now - m.user.createdTimestamp < r.age * 86400000;
    const active = Number(scope.state("raid") ?? 0) > now;
    if (!young && !active) return false;
    const reason = young ? "Новый аккаунт" : "Вход во время рейда";
    scope.record({
      actor: "Антирейд",
      target: m.id,
      event: randomUUID(),
      created: now,
      action: "raid",
      reason,
    });
    if (young && !active && r.channel)
      try {
        await channel(m.guild, r.channel).send({
          content: reason + " · " + m.id,
          allowedMentions: { parse: [] },
        });
      } catch {
        log("Не удалось уведомить о новом аккаунте");
      }
    if (!r.role) return false;
    const role = m.guild.roles.cache.get(r.role);
    if (!role || !eligible(role) || !m.manageable)
      throw Error("Карантин недоступен");
    await m.roles.add(role, reason);
    return true;
  };
}
