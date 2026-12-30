import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { EventEmitter } from "node:events";
import { Events, ChannelType, type Guild, type Client } from "discord.js";
import { Store } from "../desktop/store";
import { collectStats } from "../desktop/statsCollector";
import { stats, migrateStats } from "../desktop/stats";
import { migrateVoiceTime, voiceTime } from "../desktop/voiceTime";
import { dashboard } from "../desktop/statsDashboard";
import { exportStats } from "../desktop/statsExport";
import {
  attachStatsCommands,
  command,
  statsCard,
} from "../desktop/statsCommands";
import { due, publishStats } from "../desktop/statsReports";
import {
  initialStats,
  range,
  day,
  hour,
  validateStats,
  included,
} from "../shared/stats";
const now = Date.UTC(2026, 11, 14, 12),
  enabled = { ...initialStats, enabled: true };
function fixture(t: TestContext) {
  const store = new Store(":memory:");
  t.after(() => store.close());
  store.execute({ type: "create", name: "statistics" });
  const h = store.credentials.history,
    s = h.scope(1, "b", "g");
  s.saveModules({ ...s.modules(), stats: enabled }, "test");
  const client = Object.assign(new EventEmitter(), {
    user: { id: "b" },
    isReady: () => true,
  });
  const channels = new Map(),
    voices = new Map();
  const g = {
    id: "g",
    available: true,
    memberCount: 3,
    members: { cache: new Map() },
    channels: { cache: channels },
    voiceStates: { cache: voices },
    client,
  } as unknown as Guild;
  return { g, h, s, client, channels, voices };
}
test("stats: historical UTC voice imported once without inventing hourly sessions", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(
    "CREATE TABLE projects(id INTEGER PRIMARY KEY);INSERT INTO projects VALUES(1)",
  );
  migrateVoiceTime(db);
  const key = [1, "b", "g"];
  voiceTime(db, key).add([
    { id: "1", channel: "c", from: now, to: now + 60000 },
  ]);
  migrateStats(db);
  migrateStats(db);
  const rows = [...stats(db, key).rows(0, 999999)];
  assert.equal(rows.length, 1);
  assert.equal(rows[0].voice, 60000);
  assert.equal(rows[0].sessions, 0);
  stats(db, key).reset();
  migrateStats(db);
  assert.equal([...stats(db, key).rows(0, 999999)].length, 0);
  assert.equal(voiceTime(db, key).total("1"), 60000);
});
test("stats: dashboard, deduplication, user and channel filters, isolation", (t) => {
  const { s, g, h } = fixture(t),
    a = s.stats;
  for (let i = 0; i < 2; i++)
    a.add(now, "1", "2", { messages: 1 }, "msg", "=bad");
  a.add(now, "3", "4", { messages: 1, xp: 5 });
  a.add(now - day, "1", "2", { messages: 3 });
  a.add(now, "1", "4", { sessions: 1, peak: 2 });
  a.visit("1", "4", now, now + 30000);
  s.record({
    event: "warn-1",
    target: "1",
    created: now,
    action: "warn",
    actor: "a",
    reason: "x",
  });
  s.journal.clear();
  const d = dashboard(g, s, { period: { days: 1 } }, now);
  assert.equal(d.current.messages, 2);
  assert.equal(d.current.average, 30000);
  assert.equal(d.current.punishments, 1);
  assert.equal(d.current.active, 2);
  assert.equal(d.current.peak, 2);
  assert.equal(d.previous?.messages, 3);
  assert.equal(d.series.length, 24);
  assert.equal(d.heat[12], 2.5);
  assert.equal(
    dashboard(g, s, { period: { days: 7 }, user: "1" }, now).current.days,
    2,
  );
  assert.equal(
    dashboard(g, s, { period: { days: 0 }, channel: "4" }, now).current.xp,
    5,
  );
  assert.match(exportStats(d, "csv"), /'=bad/);
  assert.equal(JSON.parse(exportStats(d, "json")).current.voice, 30000);
  const other = h.scope(1, "b", "g2");
  other.stats.add(now, "3", "c", { messages: 2 });
  a.reset();
  assert.equal(
    dashboard(g, s, { period: { days: 0 } }, now).current.messages,
    0,
  );
  assert.equal(
    dashboard(g, other, { period: { days: 0 } }, now).current.messages,
    2,
  );
});
test("stats: voice split at local midnight and fixed offset dates", (t) => {
  const { g, s } = fixture(t);
  s.saveModules({ ...s.modules(), stats: { ...enabled, zone: 7 } }, "test");
  const midnight = now + 5 * hour;
  s.stats.visit("1", "c", midnight - 30000, midnight + 10000);
  const d = dashboard(g, s, { period: { days: 1 } }, midnight + 20000);
  assert.equal(d.current.voice, 10000);
  assert.equal(d.previous?.voice, 30000);
  assert.throws(() => range({ from: "2026-03-05", to: "2026-03-01" }, 0, now));
  assert.throws(() => validateStats({ ...enabled, time: "24:59" }));
  assert.equal(included({ ...enabled, roles: ["r"] }, "1", "c", ["r"]), false);
});
test("stats: real collectors count without ranking or message content, exclude bots, AFK and solo", (t) => {
  const { g, s, h, client, voices } = fixture(t);
  t.mock.timers.enable({ apis: ["Date"], now });
  s.saveModules({ ...s.modules(), stats: { ...enabled, solo: true } }, "test");
  const service = collectStats(client as unknown as Client, h, 1, assert.fail);
  const member = {
    id: "1",
    displayName: "Ник",
    user: { id: "1", bot: false },
    roles: { cache: new Map() },
    guild: g,
  };
  const msg = {
    id: "9",
    guild: g,
    author: member.user,
    member,
    channelId: "c",
    createdTimestamp: now,
  };
  for (let i = 0; i < 2; i++) client.emit(Events.MessageCreate, msg);
  client.emit(Events.MessageCreate, {
    ...msg,
    id: "10",
    author: { bot: true },
  });
  const sample = () => client.emit(Events.VoiceStateUpdate, null, { guild: g });
  Object.assign(g, { afkChannelId: "afk" });
  voices.set("1", { member, channelId: "v" });
  voices.set("3", { member: { ...member, id: "3" }, channelId: "afk" });
  sample();
  t.mock.timers.tick(10000);
  voices.set("2", { member: { ...member, id: "2" }, channelId: "v" });
  sample();
  sample();
  t.mock.timers.tick(12000);
  Object.assign(voices.get("2")!, { mute: true });
  sample();
  t.mock.timers.tick(9000);
  service.close();
  const d = dashboard(g, s, { period: { days: 1 } }, now);
  assert.equal(d.current.messages, 1);
  assert.equal(d.current.sessions, 2);
  assert.equal(d.current.voice, 24000);
  assert.equal(d.people[0].name, "Ник");
});
test("stats: four slash commands, leaderboard and PNG", async (t) => {
  const { s, g } = fixture(t);
  s.stats.add(now, "1", "c", { messages: 2 });
  assert.equal(command.toJSON().options?.length, 4);
  const png = await statsCard(
    dashboard(g, s, { period: { days: 7 } }, now),
    "Лидеры",
    [],
    "messages",
  );
  assert.equal(png.toString("ascii", 1, 4), "PNG");
});
test("stats: completed reports, month rollover, no duplicate sends", async (t) => {
  const { s, g, channels } = fixture(t);
  assert.deepEqual(due(enabled, "weekly", now)?.period, {
    from: "2026-12-07",
    to: "2026-12-13",
  });
  assert.deepEqual(due(enabled, "monthly", Date.UTC(2024, 2, 1, 11))?.period, {
    from: "2024-02-01",
    to: "2024-02-29",
  });
  assert.equal(due(enabled, "daily", now - 4 * hour), undefined);
  s.saveModules(
    {
      ...s.modules(),
      stats: { ...enabled, reports: ["daily"], channel: "123" },
    },
    "test",
  );
  const sent: string[] = [];
  channels.set("123", {
    type: ChannelType.GuildText,
    permissionsFor: () => ({ has: () => true }),
    send: async (m: { content: string }) => sent.push(m.content),
  });
  await publishStats(g, s, now);
  await publishStats(g, s, now + 60000);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /2026-12-13/);
});

test("Все четыре команды статистики возвращают PNG и проверяют доступ к каналу", async (t) => {
  const { client, g, h, s } = fixture(t);
  const logs: string[] = [];
  attachStatsCommands(client as unknown as Client, h, 1, (msg) =>
    logs.push(msg),
  );
  const [handler] = client.listeners(Events.InteractionCreate);
  s.stats.add(Date.now(), "1", "2", { messages: 1 });
  for (const sub of ["user", "server", "top", "channel", "denied"]) {
    let deferred = false,
      reply: unknown;
    await handler({
      isChatInputCommand: () => true,
      inCachedGuild: () => true,
      commandName: "stats",
      guild: g,
      user: { id: "1", displayName: "QA", displayAvatarURL: () => "" },
      options: {
        getSubcommand: () => (sub === "denied" ? "channel" : sub),
        getInteger: () => 7,
        getString: () => null,
        getUser: () => null,
        getChannel: () =>
          ["channel", "denied"].includes(sub)
            ? {
                name: "QA",
                id: "2",
                permissionsFor: () => ({ has: () => sub !== "denied" }),
              }
            : null,
      },
      deferReply: async () => {
        deferred = true;
      },
      editReply: async (data: unknown) => {
        reply = data;
      },
    });
    assert.ok(deferred);
    if (sub === "denied") assert.equal(reply, "Канал недоступен.");
    else
      assert.equal(
        (
          reply as { files: { attachment: Buffer }[] }
        ).files[0].attachment.toString("ascii", 1, 4),
        "PNG",
      );
  }
  assert.deepEqual(logs, []);
});
test("Ошибка подтверждения /stats не выдаётся за отказ в отправке файла", async (t) => {
  const { client, h } = fixture(t);
  const logs: string[] = [];
  attachStatsCommands(client as unknown as Client, h, 1, (msg) =>
    logs.push(msg),
  );
  const [handler] = client.listeners(Events.InteractionCreate);
  for (const code of [10062, 40060, "ECONNRESET"]) {
    let sent = 0;
    await handler({
      isChatInputCommand: () => true,
      inCachedGuild: () => true,
      commandName: "stats",
      deferReply: async () => {
        throw Object.assign(Error("sensitive"), { code });
      },
      reply: async () => {
        sent++;
      },
      editReply: async () => {
        throw Error("unexpected edit");
      },
    });
    assert.equal(sent, code === "ECONNRESET" ? 1 : 0);
  }
  assert.equal(logs.length, 3);
  assert.doesNotMatch(logs.join(" "), /sensitive|файл/);
});

test("Повторные записи статистики изолированы по серверу и каналу", (t) => {
  const { s, h } = fixture(t);
  const other = h.scope(1, "b", "other");
  for (const scope of [s, other, s]) {
    scope.stats.add(
      now,
      "42",
      "7",
      { messages: 1 },
      "ev",
      scope === s ? "Alice" : "Bob",
      now - 1000,
    );
  }
  assert.equal(s.stats.profiles(["42"]).get("42")?.name, "Alice");
  assert.equal(other.stats.profiles(["42"]).get("42")?.name, "Bob");
  assert.equal(
    [...s.stats.rows(now / hour - 24, now / hour + 24, "42", "7")][0].messages,
    1,
  );
  assert.equal(
    [...s.stats.rows(now / hour - 24, now / hour + 24, undefined, "8")].length,
    0,
  );
});
