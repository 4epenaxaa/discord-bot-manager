import test from "node:test";
import assert from "node:assert/strict";
import { Store } from "../desktop/store";
import {
  adjustXP,
  progress,
  points,
  initialRank,
  validate,
} from "../shared/ranking";
import { resizeBanner } from "../desktop/banner";
import {
  configureRanking,
  changeRating,
  VoiceMinutes,
  award,
  syncRanking,
} from "../desktop/ranking";
import { card } from "../desktop/card";
import type { GuildMember, Guild } from "discord.js";
import { createCanvas, loadImage } from "@napi-rs/canvas";
test("Геометрическая шкала и границы переходов", () => {
  assert.equal(progress(99, initialRank).level, 0);
  assert.deepEqual(progress(220, initialRank), {
    level: 2,
    current: 0,
    needed: 144,
  });
  assert.equal(progress(364, initialRank).level, 3);
  assert.throws(() => validate({ ...initialRank, ratio: 1 }));
  assert.throws(() => validate({ ...initialRank, base: 0 }));
});
test("Множители ролей, личные, временные и каналов не суммируются", () => {
  const config = {
    ...initialRank,
    multipliers: [
      { kind: "role" as const, id: "r", factor: 3, until: 500 },
      { kind: "user" as const, id: "u", factor: 2, until: 0 },
      { kind: "channel" as const, id: "c", factor: 0, until: 0 },
    ],
  };
  assert.equal(points(config, "text", "c", "u", ["r"], 1), 60);
  assert.equal(points(config, "text", "c", "u", ["r"], 500), 40);
  assert.equal(points(config, "voice", "c", "b", [], 500), 0);
});
test("Антифарм, разные источники, изоляция, место и ручная корректировка", () => {
  const db = new Store(":memory:");
  db.execute({ type: "create", name: "project" });
  const scope = db.credentials.history.scope(1, "bot", "guild");
  const scores = scope.scores;
  scores.change("a", "Mira", 20, "text", 1, 60000);
  assert.equal(scores.change("a", "Mira", 20, "text", 1, 60000), undefined);
  scores.change("a", "Mira", 10, "voice", 1000, 60000);
  scores.change("a", "Mira", 20, "text", 59999, 60000);
  assert.equal(scores.get("a")?.xp, 30);
  scores.change("b", "Alex", 50, "set", 2000, 0);
  assert.equal(scores.place("a", 30), 2);
  scores.change("a", "Mira", 20, "text", 60001, 60000);
  assert.equal(scores.place("a", 50), 1);
  assert.equal(scores.top()[0].id, "a");
  assert.equal(
    db.credentials.history.scope(1, "bot", "other").scores.top().length,
    0,
  );
  assert.throws(() => scores.change("a", "Mira", -2, "set", 0, 0));
  db.close();
});
test("Голосовая минута прерывается при уходе собеседника", () => {
  const clock = new VoiceMinutes();
  const two = [{ id: "a" }, { id: "b" }] as GuildMember[];
  const sample = (at: number, n = 2) =>
    clock.sample("g", new Map([["channel", two.slice(0, n)]]), at);
  sample(0);
  sample(50000, 1);
  sample(55000);
  assert.equal(sample(60000).length, 0);
  assert.equal(sample(115000).length, 2);
  assert.equal(sample(115001).length, 0);
});
test("Карточка PNG с кириллицей и фоном", async () => {
  const user = { name: "Мира", id: "1", xp: 85 };
  const png = await card(user, 1, initialRank);
  const second = await loadImage(
    await card(user, 1, initialRank, png.toString("base64")),
  );
  assert.equal(second.width, 900);
  assert.equal(second.height, 300);
});
test("Чужую /rank не перезаписываем", async () => {
  const guild = {
    commands: {
      fetch: async () => [{ type: 1, name: "rank", description: "Другая" }],
    },
  } as unknown as Guild;
  await assert.rejects(syncRanking(guild, true), /занято/);
});
test("Награда выдаётся на переходе, повтор события не начисляет опыт", async () => {
  const db = new Store(":memory:");
  db.execute({ type: "create", name: "A" });
  const scope = db.credentials.history.scope(1, "bot", "guild");
  const role = {
    permissions: { any: () => false },
    editable: true,
    id: "reward",
    guild: { id: "g", channels: { cache: [] } },
  };
  let grants = 0;
  const member = {
    id: "a",
    displayName: "Mira",
    user: { bot: false },
    guild: { roles: { cache: new Map([["reward", role]]) } },
    roles: {
      cache: new Map(),
      add: async () => {
        grants++;
      },
    },
  } as unknown as GuildMember;
  await award(scope, member, "text", "c", 1);
  assert.equal(scope.scores.get("a"), undefined);
  scope.saveModules(
    {
      ...scope.modules(),
      ranking: {
        ...initialRank,
        enabled: true,
        text: 100,
        rewards: [{ role: "reward", level: 1 }],
      },
    },
    "test",
  );
  await award(scope, member, "text", "c", 1);
  await award(scope, member, "text", "c", 1);
  assert.equal(grants, 1);
  assert.equal(scope.scores.get("a")?.xp, 100);
  db.close();
});

test("Смена уровня сохраняет долю прогресса, set задаёт начало уровня", () => {
  assert.equal(adjustXP(50, initialRank, "add", 2), 292);
  assert.equal(adjustXP(292, initialRank, "remove", 2), 50);
  assert.equal(adjustXP(292, initialRank, "set", 1), 100);
  assert.equal(adjustXP(292, initialRank, "set", 0), 0);
  assert.equal(adjustXP(292, initialRank, "give", 100), 392);
  assert.throws(() => adjustXP(0, initialRank, "remove", 1));
  assert.throws(() => adjustXP(0, initialRank, "set", 9999));
  assert.throws(() => adjustXP(1e9, initialRank, "give", 1));
});
test("Личный фон изолирован от других участников, серверов и общего фона", async () => {
  const db = new Store(":memory:");
  db.execute({ type: "create", name: "A" });
  const scope = db.credentials.history.scope(1, "b", "g");
  const png = await card({ name: "Лена", id: "a", xp: 50 }, 1, initialRank);
  const photo = await resizeBanner(png);
  const img = await loadImage(Buffer.from(photo, "base64"));
  assert.deepEqual([img.width, img.height], [900, 300]);
  await assert.rejects(resizeBanner(Buffer.from("invalid")));
  scope.photo("default");
  scope.scores.setBanner("a", photo);
  assert.equal(scope.scores.banner("a"), photo);
  assert.equal(scope.scores.banner("b"), undefined);
  assert.equal(
    db.credentials.history.scope(1, "b", "other").scores.banner("a"),
    undefined,
  );
  scope.scores.setBanner("a");
  assert.equal(scope.scores.banner("a"), undefined);
  assert.equal(scope.photo(), "default");
  db.close();
});
test("Настройки 0.6.0 сохраняют XP и получают коэффициент", () => {
  const db = new Store(":memory:");
  db.execute({ type: "create", name: "A" });
  const scope = db.credentials.history.scope(1, "b", "g");
  const old = { ...initialRank, base: 150, step: 30, ratio: undefined };
  scope.saveModules(
    { ...scope.modules(), ranking: old as unknown as typeof initialRank },
    "test",
  );
  scope.scores.change("a", "A", 333, "set", 1, 0);
  const config = scope.modules().ranking;
  assert.equal(config.ratio, 1.2);
  assert.equal(config.base, 150);
  assert.equal(scope.scores.get("a")?.xp, 333);
  assert.equal("step" in config, false);
  db.close();
});
test("Выдача опыта требует права управления сервером и прибавляет XP", async () => {
  const db = new Store(":memory:");
  db.execute({ type: "create", name: "A" });
  const scope = db.credentials.history.scope(1, "b", "g");
  scope.saveModules(
    { ...scope.modules(), ranking: { ...initialRank, enabled: true } },
    "test",
  );
  scope.scores.change("a", "A", 80, "set", 1, 0);
  let allowed = false;
  const i = {
    memberPermissions: { has: () => allowed },
    user: { id: "admin" },
    guild: {
      members: {
        fetch: async () => ({
          id: "a",
          user: { bot: false },
          displayName: "A",
        }),
      },
    },
    options: {
      getUser: () => ({ id: "a" }),
      getSubcommand: () => "give",
      getInteger: () => 25,
    },
  } as unknown as Parameters<typeof changeRating>[0];
  assert.match(await changeRating(i, scope), /право/);
  assert.equal(scope.scores.get("a")?.xp, 80);
  allowed = true;
  assert.match(await changeRating(i, scope), /80 → 105/);
  assert.equal(scope.scores.get("a")?.xp, 105);
  db.close();
});
test("Пять команд рейтинга сериализуются для Discord", async () => {
  const names: string[] = [];
  await syncRanking(
    {
      commands: {
        fetch: async () => [],
        create: async (c: { toJSON: () => { name: string } }) =>
          names.push(c.toJSON().name),
      },
    } as unknown as Guild,
    true,
  );
  assert.deepEqual(names.sort(), ["banner", "level", "rank", "top", "xp"]);
});

test("Новая награда выдаётся на пороге и выше, включая участников вне топа", async () => {
  const db = new Store(":memory:");
  db.execute({ type: "create", name: "A" });
  const scope = db.credentials.history.scope(1, "b", "g");
  const config = { ...initialRank, enabled: true };
  scope.saveModules({ ...scope.modules(), ranking: config }, "test");
  const role = {
    id: "123456789012345678",
    name: "Пятый",
    permissions: { any: () => false },
    editable: true,
    guild: { id: "g", channels: { cache: [] } },
  };
  const granted: string[] = [],
    checked: string[] = [];
  const g: Guild = {
    commands: { fetch: async () => [], create: async () => {} },
    roles: { cache: new Map([[role.id, role]]) },
    members: {
      fetch: async (id: string) => {
        checked.push(id);
        if (id === "1") throw Error("left");
        return {
          id,
          guild: g,
          pending: id === "2",
          user: { bot: id === "3" },
          roles: {
            cache: new Set(id === "4" ? [role.id] : []),
            add: async () => {
              granted.push(id);
            },
          },
        };
      },
    },
  } as unknown as Guild;
  for (let n = 0; n < 14; n++)
    scope.scores.change(
      String(n),
      "A",
      n === 0 ? 743 : n === 13 ? 744 : 1000,
      "set",
      1,
      0,
    );
  const next = { ...config, rewards: [{ level: 5, role: role.id }] };
  await configureRanking(g, scope, next);
  assert.deepEqual(
    granted.sort(),
    ["5", "6", "7", "8", "9", "10", "11", "12", "13"].sort(),
  );
  assert.equal(checked.length, 13);
  await configureRanking(g, scope, { ...next, text: 25 });
  assert.equal(checked.length, 13);
  db.close();
});
test("Карточка рисует круглый аватар и переживает повреждённое фото", async () => {
  const canvas = createCanvas(900, 300);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ff0000";
  ctx.fillRect(0, 0, 900, 300);
  const user = { name: "Мира", xp: 744, id: "a" };
  const png = await card(
    user,
    1,
    initialRank,
    undefined,
    canvas.toBuffer("image/png"),
  );
  ctx.drawImage(await loadImage(png), 0, 0);
  assert.deepEqual([...ctx.getImageData(85, 62, 1, 1).data], [255, 0, 0, 255]);
  assert.notEqual(ctx.getImageData(48, 25, 1, 1).data[0], 255);
  assert.ok(
    (await card(user, 1, initialRank, undefined, Buffer.from("invalid")))
      .length,
  );
});

import {
  VoicePresence,
  voiceTime,
  migrateVoiceTime,
} from "../desktop/voiceTime";
import { formatVoiceTime } from "../shared/ranking";
import { DatabaseSync } from "node:sqlite";
test("Голосовое время: переход, полночь, повторное событие, выход, остановка и изоляция", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE projects(id INTEGER PRIMARY KEY);INSERT INTO projects VALUES(1)",
  );
  migrateVoiceTime(db);
  const store = voiceTime(db, [1, "b", "g"]);
  const tracker = new VoicePresence(store.add);
  const at = 86400000;
  const room = new Map([["a", "first"]]);
  tracker.sample(room, at - 3000);
  tracker.sample(room, at - 2000);
  room.set("a", "second");
  room.set("b", "second");
  tracker.sample(room, at + 1500);
  tracker.sample(room, at + 31500);
  room.delete("a");
  tracker.sample(room, at + 32000);
  tracker.stop(at + 35000);
  tracker.stop(at + 36000);
  assert.deepEqual(store.top(), [
    { id: "a", ms: 35000 },
    { id: "b", ms: 33500 },
  ]);
  assert.equal(store.total("a"), 35000);
  assert.equal(voiceTime(db, [1, "b", "other"]).total("a"), 0);
  assert.equal(voiceTime(db, [1, "other", "g"]).total("a"), 0);
  assert.deepEqual(
    db
      .prepare("SELECT ms FROM voice_time WHERE channel='first' ORDER BY day")
      .all()
      .map((row) => row.ms),
    [3000, 1500],
  );
  assert.equal(formatVoiceTime(90061000), "25 ч 1 мин 1 с");
  tracker.sample(room, at + 40000);
  tracker.sample(room, at + 150000);
  tracker.stop(at + 151000);
  assert.equal(store.total("b"), 34500);
  db.close();
});

import { EventEmitter } from "node:events";
import { Events, type Client } from "discord.js";
import { attachRanking } from "../desktop/ranking";
test("Голосовая статистика без XP исключает ботов, AFK и разрыв связи", (t) => {
  const db = new Store(":memory:");
  db.execute({ type: "create", name: "project" });
  const history = db.credentials.history,
    scope = history.scope(1, "bot", "g");
  scope.saveModules(
    {
      ...scope.modules(),
      ranking: { ...initialRank, enabled: true, voice: 0 },
    },
    "test",
  );
  const client = Object.assign(new EventEmitter(), {
    isReady: () => true,
    user: { id: "bot" },
  });
  const state = (id: string, channelId: string, bot = false) => ({
    channelId,
    member: { id, user: { bot } },
    mute: id === "silent",
  });
  const guild = {
    id: "g",
    available: true,
    afkChannelId: "afk",
    client,
    voiceStates: {
      cache: [
        state("a", "voice"),
        state("silent", "voice"),
        state("b", "afk"),
        state("bot", "voice", true),
      ],
    },
  };
  const sample = () => client.emit(Events.VoiceStateUpdate, {}, { guild });
  let now = 1000;
  t.mock.method(Date, "now", () => now);
  const stop = attachRanking(
    client as unknown as Client,
    history,
    1,
    assert.fail,
  );
  try {
    sample();
    now += 5000;
    guild.voiceStates.cache.push(state("c", "voice"));
    sample();
    now += 7000;
    client.emit(Events.ShardDisconnect);
    now += 20000;
    sample();
    now += 4000;
    stop();
    assert.equal(scope.voiceTime.total("a"), 11000);
    assert.equal(scope.voiceTime.total("c"), 11000);
    assert.equal(scope.voiceTime.top().length, 2);
    assert.deepEqual(scope.scores.top(), []);
  } finally {
    stop();
    db.close();
  }
});
