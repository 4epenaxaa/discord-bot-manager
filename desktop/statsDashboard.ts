import type { Guild } from "discord.js";
import type { Scope } from "./history";
import type { Activity } from "./stats";
import { progress } from "../shared/ranking";
import {
  initialStats,
  range,
  iso,
  type StatsQuery,
  type Totals,
  type Dashboard,
} from "../shared/stats";

class Sum {
  messages = 0;
  voice = 0;
  sessions = 0;
  xp = 0;
  joins = 0;
  leaves = 0;
  punishments = 0;
  peak = 0;
  last = 0;
  observed = 0;
  constructor(private individual = false) {}
  active?: Set<string>;
  authors?: Set<string>;
  days = new Set<number>();
  add(r: Activity, d: number) {
    this.messages += r.messages;
    this.voice += r.voice;
    this.sessions += r.sessions;
    this.xp += r.xp;
    this.joins += r.joins;
    this.leaves += r.leaves;
    this.punishments += r.punishments;
    this.peak = Math.max(this.peak, r.peak);
    this.last = Math.max(this.last, r.last);
    if (r.last) this.observed += r.voice;
    if (!this.individual && r.messages)
      (this.authors ??= new Set()).add(r.user);
    if (r.voice || r.messages || r.sessions || r.xp) {
      if (!this.individual) (this.active ??= new Set()).add(r.user);
      this.days.add(d);
    }
  }
  values(): Totals {
    const {
      messages,
      voice,
      sessions,
      xp,
      joins,
      leaves,
      punishments,
      peak,
      active,
      authors,
      days,
    } = this;
    return {
      messages,
      voice,
      sessions,
      xp,
      joins,
      leaves,
      punishments,
      peak,
      active: this.individual ? Number(days.size > 0) : (active?.size ?? 0),
      authors: this.individual ? Number(messages > 0) : (authors?.size ?? 0),
      days: days.size,
      growth: joins - leaves,
      average: sessions ? Math.round(this.observed / sessions) : 0,
    };
  }
}
function group<K>(map: Map<K, Sum>, k: K, individual = false) {
  let sum = map.get(k);
  if (!sum) {
    sum = new Sum(individual);
    map.set(k, sum);
  }
  return sum;
}
export function dashboard(
  g: Guild,
  s: Scope,
  q: StatsQuery,
  now = Date.now(),
): Dashboard {
  const modules = s.modules(),
    { zone } = modules.stats ?? initialStats;
  const { start, end } = range(q.period, zone, now);
  const total = new Sum(),
    prior = new Sum(),
    people = new Map<string, Sum>(),
    channels = new Map<string, Sum>(),
    points = new Map<number, Sum>(),
    heat = Array<number>(168).fill(0);
  let first = end;
  const from = start ? start - (end - start + 1) : 0;
  for (const r of s.stats.rows(
    from * 24 - Math.max(0, zone),
    (end + 1) * 24 - Math.min(0, zone),
    q.user,
    q.channel,
  )) {
    // Imported voice totals have a UTC date but no known hour.
    const old = !!r.legacy;
    const h = r.bucket + (old ? 0 : zone),
      d = Math.floor(h / 24);
    if (d < from || d > end) continue;
    if (d < start) {
      prior.add(r, d);
      continue;
    }
    first = Math.min(first, d);
    total.add(r, d);
    group(people, r.user, true).add(r, d);
    if (r.channel) group(channels, r.channel).add(r, d);
    if (!old)
      heat[((d + 3) % 7) * 24 + (h % 24)] += r.messages + r.voice / 60000;
    if (!old || start !== end) group(points, start === end ? h : d).add(r, d);
  }
  const series = [];
  for (
    let i = start === end ? start * 24 : start || first;
    i <= (start === end ? end * 24 + 23 : end);
    i++
  ) {
    series.push({
      label:
        start === end ? (i % 24).toString().padStart(2, "0") + ":00" : iso(i),
      values: (points.get(i) ?? new Sum()).values(),
    });
  }
  if (q.user) group(people, q.user, true);
  const saved = s.stats.profiles(people.keys());
  if (q.channel) group(channels, q.channel);
  const scores = q.user ? s.scores : undefined;
  return {
    start: start || first,
    end,
    zone,
    members: g.memberCount,
    current: total.values(),
    previous: start ? prior.values() : undefined,
    heat,
    series,
    people: [...people].map(([id, a]) => {
      const member = g.members.cache.get(id),
        p = saved.get(id),
        score = scores?.get(id);
      return {
        id,
        name: member?.displayName ?? p?.name ?? score?.name ?? id,
        joined: member?.joinedTimestamp ?? p?.joined,
        last: a.last,
        level: scores
          ? progress(score?.xp ?? 0, modules.ranking).level
          : undefined,
        avatar: member?.displayAvatarURL({ extension: "png", size: 64 }),
        ...a.values(),
      };
    }),
    channels: [...channels].map(([id, a]) => ({
      id,
      name: g.channels.cache.get(id)?.name ?? id,
      last: a.last,
      ...a.values(),
    })),
  };
}
