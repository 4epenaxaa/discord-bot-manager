import { publishStats } from "./statsReports";
import { Events, type Client, type Guild, type GuildMember } from "discord.js";
import { initialStats, included } from "../shared/stats";
import { VoicePresence } from "./voiceTime";
import type { History } from "./history";

export function collectStats(
  client: Client,
  history: History,
  project: number,
  log: (s: string) => void,
) {
  const scope = (g: Guild) => history.scope(project, g.client.user.id, g.id);
  const trackers = new Map<
    string,
    { clock: VoicePresence; active: Map<string, string>; hour: number }
  >();
  function stop(id: string) {
    trackers.get(id)?.clock.stop(Date.now());
    trackers.delete(id);
  }
  function stopAll() {
    for (const id of trackers.keys()) stop(id);
  }
  function sample(g: Guild) {
    if (!client.isReady() || !g.available) return stop(g.id);
    const s = scope(g),
      c = s.modules().stats ?? initialStats;
    if (!c.enabled) return stop(g.id);
    const now = Date.now(),
      store = s.stats;
    let t = trackers.get(g.id);
    if (!t) {
      t = {
        clock: new VoicePresence((rows) => {
          for (const r of rows) store.visit(r.id, r.channel, r.from, r.to);
        }),
        active: new Map(),
        hour: -1,
      };
      trackers.set(g.id, t);
    }
    const groups = new Map<string, GuildMember[]>();
    for (const v of g.voiceStates.cache.values()) {
      const m = v.member,
        ch = v.channelId;
      if (
        !ch ||
        !m ||
        m.user.bot ||
        m.pending ||
        v.mute ||
        v.deaf ||
        v.suppress ||
        (!c.afk && ch === g.afkChannelId) ||
        !included(c, m.id, ch, [...m.roles.cache.keys()], v.channel?.parentId)
      )
        continue;
      const group = groups.get(ch) ?? [];
      group.push(m);
      groups.set(ch, group);
    }
    const active = new Map<string, string>();
    for (const [ch, group] of groups) {
      if (group.length < 2) continue;
      if (
        t.hour !== Math.floor(now / 3600000) &&
        t.active.get(group[0].id) === ch
      )
        store.add(now, group[0].id, ch, { peak: group.length });
      for (const m of group) {
        active.set(m.id, ch);
        if (t.active.get(m.id) !== ch)
          store.add(
            now,
            m.id,
            ch,
            { sessions: 1, peak: group.length },
            undefined,
            m.displayName,
            m.joinedTimestamp,
          );
      }
    }
    t.clock.sample(active, now);
    t.active = active;
    t.hour = Math.floor(now / 3600000);
  }
  function safe<T>(handler: (value: T) => void) {
    return (v: T) => {
      try {
        handler(v);
      } catch {
        log("Не удалось сохранить событие статистики.");
      }
    };
  }
  client.on(
    Events.MessageCreate,
    safe<import("discord.js").Message>((m) => {
      if (!m.guild || m.author.bot || m.webhookId) return;
      const s = scope(m.guild),
        c = s.modules().stats ?? initialStats;
      if (
        !included(
          c,
          m.author.id,
          m.channelId,
          [...(m.member?.roles.cache.keys() ?? [])],
          m.guild.channels.cache.get(m.channelId)?.parentId,
        )
      )
        return;
      s.stats.add(
        m.createdTimestamp,
        m.author.id,
        m.channelId,
        { messages: 1 },
        "m" + m.id,
        m.member?.displayName ?? m.author.displayName,
        m.member?.joinedTimestamp,
      );
    }),
  );
  for (const event of [
    Events.GuildMemberAdd,
    Events.GuildMemberRemove,
  ] as const) {
    client.on(
      event,
      safe<GuildMember | import("discord.js").PartialGuildMember>((m) => {
        const s = scope(m.guild),
          c = s.modules().stats ?? initialStats;
        if (m.user?.bot || !included(c, m.id, "", [...m.roles.cache.keys()]))
          return;
        const now = Date.now();
        s.stats.add(
          now,
          m.id,
          "",
          event === Events.GuildMemberAdd ? { joins: 1 } : { leaves: 1 },
          event + m.id + ":" + (m.joinedTimestamp ?? Math.floor(now / 10000)),
          m.displayName,
          m.joinedTimestamp,
        );
      }),
    );
  }
  const update = safe(sample);
  client.on(Events.VoiceStateUpdate, (_, v) => update(v.guild));
  client.on(Events.ShardDisconnect, stopAll);
  client.on(Events.GuildDelete, (g) => stop(g.id));
  client.on(Events.GuildUnavailable, (g) => stop(g.id));
  const pending = new Set<string>();
  let checked = 0;
  let last = 0;
  function tick() {
    if (!client.isReady()) return;
    const now = Date.now();
    for (const g of client.guilds.cache.values())
      try {
        sample(g);
        if (g.available && now - checked >= 60000 && !pending.has(g.id)) {
          const t = trackers.get(g.id);
          t?.clock.sample(t.active, now, true);
          pending.add(g.id);
          void publishStats(g, scope(g), now)
            .catch(() => log("Не удалось отправить отчёт · " + g.name))
            .finally(() => pending.delete(g.id));
        }
        if (now - last > 3600000) scope(g).stats.prune(now);
      } catch {
        log("Не удалось обновить статистику сервера.");
      }
    if (now - checked >= 60000) checked = now;
    if (now - last > 3600000) last = now;
  }
  client.once(Events.ClientReady, tick);
  const timer = setInterval(tick, 10000);
  timer.unref();
  return {
    stop,
    close() {
      clearInterval(timer);
      stopAll();
    },
  };
}
