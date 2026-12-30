import { custom } from "./studioModules";
import type { Guild } from "discord.js";
import { createHash } from "node:crypto";
import { channel } from "./community";
import { dashboard } from "./statsDashboard";
import type { Scope } from "./history";
import {
  type Frequency,
  type StatsConfig,
  iso,
  localDay,
  day,
  hour,
  metrics,
  display,
  sorted,
} from "../shared/stats";
export function due(c: StatsConfig, type: Frequency, now: number) {
  const today = localDay(now, c.zone),
    date = new Date(today * day);
  const [h, m] = c.time.split(":").map(Number);
  const at = today * day + (h - c.zone) * hour + m * 60000;
  if (
    now < at ||
    (type === "weekly" && date.getUTCDay() !== 1) ||
    (type === "monthly" && date.getUTCDate() !== 1)
  )
    return;
  const start =
    type === "monthly"
      ? Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1) / day
      : today - (type === "weekly" ? 7 : 1);
  return { period: { from: iso(start), to: iso(today - 1) }, at };
}
export async function publishStats(g: Guild, s: Scope, now: number) {
  const c = s.modules().stats;
  if (!c?.enabled) return;
  for (const type of new Set(c.reports)) {
    const slot = due(c, type, now),
      key = "stats-report-" + type;
    if (
      !slot ||
      slot.at < Number(s.state("stats-since") ?? 0) ||
      s.state(key) === slot.period.to
    )
      continue;
    const dest = channel(g, c.channel);
    const d = dashboard(g, s, { period: slot.period }, now);
    const lines = [
      "**Статистика · " + slot.period.from + " — " + slot.period.to + "**",
      ...c.fields.map((k) => metrics[k] + " · " + display(k, d.current[k])),
    ];
    if (c.top)
      for (const k of ["messages", "voice"] as const) {
        const rows = sorted(d.people, k).slice(0, 5);
        if (rows.length)
          lines.push(
            "**" + metrics[k] + " · лидеры**",
            ...rows.map(
              (r, i) => i + 1 + ". <@" + r.id + "> · " + display(k, r[k]),
            ),
          );
      }
    const nonce = createHash("sha256")
      .update(g.id + key + slot.period.to)
      .digest("hex")
      .slice(0, 24);
    await dest.send({
      content: lines.join("\n"),
      ...custom(g, s, "stats", c.channel, lines.join("\n")),
      allowedMentions: { parse: [] },
      nonce,
      enforceNonce: true,
    });
    s.state(key, slot.period.to);
  }
}
