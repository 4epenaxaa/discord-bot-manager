import { portalIntents } from "../desktop/client";
import { intentStatus } from "../shared/modules";
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { Client, Events } from "discord.js";
import { discordProfile as identify, profileBody } from "../desktop/profile";
import { Store } from "../desktop/store";
import { Bots } from "../desktop/bots";
import { invite } from "../shared/bot";
const id = "123456789012345678";
test("Приглашение содержит только выбранные права", () => {
  const link = new URL(invite(id, 3072));
  assert.equal(link.hostname, "discord.com");
  assert.equal(link.searchParams.get("permissions"), "3072");
  assert.equal(link.searchParams.get("scope"), "bot applications.commands");
  assert.equal(
    new URL(invite(id, 76800)).searchParams.get("permissions"),
    "76800",
  );
  assert.throws(() => invite(id, 8));
  assert.throws(() => invite("bad", 0));
});
test("Проверка токена и безопасная ошибка API", async () => {
  const token = "a".repeat(50);
  const result = await identify(token, async (_, options) => {
    assert.deepEqual(options?.headers, { Authorization: "Bot " + token });
    return Response.json({ id, username: "Nova", bot: true });
  });
  assert.equal(result.name, "Nova");
  await assert.rejects(
    identify(token, async () => new Response(null, { status: 401 })),
    /отклонил/,
  );
  await assert.rejects(
    identify(token, async () => {
      throw Error(token);
    }),
    /недоступен/,
  );
});
class FakeClient extends EventEmitter {
  online = false;
  ws = { ping: 35 };
  guilds = { cache: [] };
  isReady() {
    return this.online;
  }
  async login() {
    this.online = true;
  }
  async destroy() {
    this.online = false;
  }
}
test("Два независимых бота, ping, перезапуск, отзыв и отсутствие секретов в статусе", async () => {
  const store = new Store(":memory:");
  const clients: FakeClient[] = [];
  const bots = new Bots(
    store.credentials,
    async () => "temporary",
    () => {
      const client = new FakeClient();
      clients.push(client);
      return client as unknown as Client;
    },
  );
  for (const project of [1, 2]) {
    store.execute({ type: "create", name: String(project) });
    store.credentials.save(
      project,
      { id: id + project, name: "Test", avatar: null },
      "sealed",
    );
    const status = await bots.execute({ project, type: "start" });
    assert.equal(status.phase, "online");
    assert.doesNotMatch(JSON.stringify(status), /sealed|temporary/);
  }
  let reply = "";
  clients[0].emit(Events.InteractionCreate, {
    isButton: () => false,
    isStringSelectMenu: () => false,
    isChatInputCommand: () => true,
    inGuild: () => true,
    inCachedGuild: () => true,
    commandName: "ping",
    reply: (message: string) => {
      reply = message;
    },
  });
  assert.match(reply, /Pong! 35/);
  await bots.execute({ project: 1, type: "restart" });
  assert.equal(clients[0].online, false);
  assert.equal(clients[2].online, true);
  await bots.execute({ project: 1, type: "stop" });
  assert.equal(clients[1].online, true);
  await bots.execute({ project: 1, type: "forget" });
  assert.equal(store.credentials.secret(1), undefined);
  assert.equal(store.credentials.secret(2), "sealed");
  store.close();
});

test("Профиль обновляет только выбранные поля и сохраняет локальное название", async () => {
  const store = new Store(":memory:");
  store.execute({ type: "create", name: "Локальный" });
  store.credentials.save(1, { id, name: "Nova", avatar: null }, "sealed");
  const avatar = "data:image/png;base64,iVBORw0KGgo=";
  let expected: import("../shared/bot").ProfilePatch = {};
  let denied = false;
  const bots = new Bots(
    store.credentials,
    async () => "x".repeat(48),
    undefined,
    async (url, options) => {
      assert.equal(url, "https://discord.com/api/v10/users/@me");
      assert.equal(options?.method, "PATCH");
      assert.deepEqual(JSON.parse(String(options?.body)), expected);
      if (denied) return Response.json({ retry_after: 5 }, { status: 429 });
      return Response.json({
        id,
        username: expected.username ?? "Mira",
        avatar: expected.avatar ? "img" : null,
        bot: true,
      });
    },
  );
  const edit = (changes: import("../shared/bot").ProfilePatch, botId = id) =>
    bots.execute({ type: "profile", project: 1, botId, changes });
  await assert.rejects(edit({ username: "New" }, "another"), /изменился/);
  expected = { username: "Mira" };
  assert.equal((await edit(expected)).bot?.name, "Mira");
  expected = { avatar };
  assert.match((await edit(expected)).bot!.avatar!, /img.png/);
  expected = { username: "Fox", avatar: null };
  denied = true;
  await assert.rejects(edit(expected), /5 с/);
  assert.equal(store.credentials.find(1)?.name, "Mira");
  denied = false;
  assert.deepEqual(
    { ...(await edit(expected)).bot },
    {
      id,
      name: "Fox",
      avatar: null,
    },
  );
  assert.equal(store.credentials.secret(1), "sealed");
  assert.equal(store.execute({ type: "read" }).projects[0].name, "Локальный");
  store.close();
});
test("Отклоняет неверные данные профиля", () => {
  for (const patch of [
    {},
    { username: " " },
    { username: "x".repeat(33) },
    { avatar: "https://example.com" },
  ])
    assert.throws(() => profileBody(patch));
});

test("Мастер различает флаги Discord и текущие подписки бота", () => {
  for (const flag of [16384, 32768])
    assert.deepEqual(portalIntents(flag), {
      membersAllowed: true,
      contentAllowed: false,
    });
  for (const flag of [262144, 524288])
    assert.deepEqual(portalIntents(flag), {
      membersAllowed: false,
      contentAllowed: true,
    });
  assert.equal(
    intentStatus(false, portalIntents(32768 | 524288).membersAllowed),
    "Включено в Discord",
  );
  assert.equal(
    intentStatus(false, portalIntents(0).contentAllowed),
    "Выключено в Discord",
  );
  assert.equal(
    intentStatus(false, portalIntents(undefined).membersAllowed),
    "Нет данных от Discord",
  );
  assert.equal(intentStatus(true), "Используется");
});

test("Восстановление сверяет профиль и VPS, повторяет сетевые ошибки и уважает остановку", async () => {
  const store = new Store(":memory:");
  const project = 1;
  store.execute({ type: "create", name: "QA" });
  store.credentials.save(project, { id, name: "QA", avatar: null }, "sealed");
  let calls = 0,
    mode = "network",
    wanted: string | undefined;
  const bots = new Bots(
    store.credentials,
    async () => "temporary",
    () => {
      calls++;
      const c = new FakeClient();
      if (mode !== "ok")
        c.login = async () => {
          throw Object.assign(Error("test"), { code: mode });
        };
      return c as unknown as Client;
    },
  );
  bots.recovery = {
    notify: (_, bot) => {
      wanted = bot;
    },
    allowed: (p) => !store.vps.reserved(p),
    delays: [25, 30],
  };
  const pause = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms));
  const stop = () => bots.execute({ type: "stop", project });
  try {
    assert.equal(await bots.recover(project, "other"), false);
    store.vps.reserve(project);
    assert.equal(await bots.recover(project, id), false);
    store.vps.release(project);
    assert.equal(calls, 0);
    await bots.recover(project, id);
    mode = "ok";
    await pause(90);
    assert.equal(calls, 2);
    assert.equal(bots.phase(project), "online");
    assert.equal(wanted, id);
    assert.equal(await bots.recover(project, id), false);
    await stop();
    mode = "network";
    await bots.recover(project, id);
    await stop();
    await pause(75);
    assert.equal(calls, 3);
    assert.equal(wanted, undefined);
    mode = "TokenInvalid";
    await bots.recover(project, id);
    await pause(75);
    assert.equal(calls, 4);
    assert.equal(bots.phase(project), "failed");
    mode = "network";
    await bots.recover(project, id);
    for (let i = 0; i < 60 && bots.phase(project) !== "failed"; i++)
      await pause(10);
    assert.equal(calls, 7);
    assert.equal(bots.phase(project), "failed");
  } finally {
    await stop();
    store.close();
  }
});

test("Один обработчик Discord направляет команды и кнопки в нужный модуль", async () => {
  const { listen, gates } = await import("../desktop/interaction");
  const c = new EventEmitter() as unknown as Client;
  const calls: string[] = [];
  gates.set(c, async (i, fn) => fn(i));
  for (const key of [
    "rank",
    "mod",
    "music",
    "ping",
    "studio",
    "dbm",
    "role",
    "pick17",
    "stats",
    "check17",
    "invites",
  ])
    listen(c, key, async () => {
      calls.push(key);
    });
  assert.equal(c.listenerCount(Events.InteractionCreate), 1);
  for (const name of ["top", "userinfo", "ping", "unknown", ""])
    (c as unknown as EventEmitter).emit(Events.InteractionCreate, {
      commandName: name,
      isChatInputCommand: () => !!name,
      isButton: () => !name,
      customId: "dbmusic:pause",
    });
  assert.deepEqual(calls, ["rank", "mod", "ping", "music"]);
});
