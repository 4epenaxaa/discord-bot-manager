import {
  AuditLogEvent as A,
  PermissionFlagsBits as P,
  type GuildAuditLogsEntry,
  type Guild,
} from "discord.js";
import {
  risks,
  type Entry,
  type JournalConfig,
  type Risk,
} from "../shared/journal";

const direct: Partial<Record<A, Risk>> = {
  [A.ChannelDelete]: "channels",
  [A.RoleDelete]: "roles",
  [A.MemberBanAdd]: "bans",
  [A.MemberKick]: "kicks",
  [A.BotAdd]: "bot",
  [A.WebhookCreate]: "webhook",
  [A.ChannelOverwriteCreate]: "permissions",
  [A.ChannelOverwriteUpdate]: "permissions",
  [A.ChannelOverwriteDelete]: "permissions",
};
const admin = (x: unknown) =>
  /^\d+$/.test(String(x)) && (BigInt(String(x)) & P.Administrator) !== 0n;
export function classify(e: GuildAuditLogsEntry, g: Guild, row: Entry) {
  const result = new Set<Risk>();
  const risk = direct[e.action];
  if (risk) result.add(risk);
  for (const change of e.changes ?? []) {
    if (
      change.key === "permissions" ||
      change.key === "permission_overwrites"
    ) {
      result.add("permissions");
      if (
        change.key === "permissions" &&
        !admin(change.old) &&
        admin(change.new)
      )
        result.add("admin");
    }
    if (
      change.key === "$add" &&
      row.role &&
      row.event.includes("$add") &&
      g.roles.cache.get(row.role)?.permissions.has(P.Administrator, false)
    )
      result.add("admin");
  }
  return [...result];
}
export class Alerts {
  private samples = new Map<string, number[]>();
  private sweep = 0;
  check(guild: string, c: JournalConfig, row: Entry, now = Date.now()) {
    const alerts: { entry: Entry; dest: string | undefined }[] = [];
    if (now >= this.sweep) {
      for (const [id, v] of this.samples)
        if (v[v.length - 1] < now - 3600000) this.samples.delete(id);
      this.sweep = now + 60000;
    }
    for (const risk of row.risks ?? []) {
      const threshold = c.alarms[risk];
      if (!threshold) continue;
      const { count, seconds, channel } = threshold;
      const key = [guild, row.actor ?? "?", risk, count, seconds].join(":");
      const list = (this.samples.get(key) ?? []).filter(
        (t) => t > now - seconds * 1000,
      );
      list.push(now);
      if (list.length < count) {
        this.samples.set(key, list);
        continue;
      }
      this.samples.delete(key);
      alerts.push({
        entry: {
          ...row,
          category: "security",
          kind: risks[risk],
          event: "security:" + risk + ":" + row.event,
          detail:
            count + " за " + seconds + " с · " + row.kind + " · " + row.event,
        },
        dest: channel || c.routes.security,
      });
    }
    return alerts;
  }
}
