import test from "node:test";
import assert from "node:assert/strict";
import { Detector, validateRules } from "../desktop/automod";
import { defaults, filters, type Filter } from "../shared/modules";
import { Store } from "../desktop/store";
test("Повторы разделены по участникам, правки не считаются", () => {
  const d = new Detector();
  for (const time of [1, 2])
    assert.equal(d.check("a", "ok", defaults, time), undefined);
  assert.equal(d.check("a", "ok", defaults, 3, true), undefined);
  assert.equal(d.check("b", "ok", defaults, 3), undefined);
  assert.equal(d.check("a", "ok", defaults, 4), filters.repeat);
  assert.equal(d.check("a", "ok", defaults, 9000), undefined);
  for (let i = 0; i < 5; i++)
    assert.equal(d.check("z", String(i), defaults, i), undefined);
  assert.equal(d.check("z", "6", defaults, 6), filters.flood);
});
test("Фильтры и сохранение в пределах проекта", () => {
  const db = new Store(":memory:");
  db.execute({ type: "create", name: "A" });
  const r = {
    ...defaults,
    enabled: true,
    checks: Object.keys(filters) as Filter[],
    words: "слово, тест",
  };
  const scope = db.credentials.history.scope(1, "bot", "guild");
  scope.saveModules({ ...scope.modules(), rules: r }, "test");
  assert.equal(
    db.credentials.history.scope(1, "bot", "other").modules().rules.enabled,
    false,
  );
  assert.deepEqual(db.credentials.history.configs(1, "bot")[0].rules, r);
  assert.throws(() => validateRules({ ...r, words: "", checks: [] }));
  for (const text of [
    "https://example.com",
    "discord.gg/demo",
    "ТЕСТ",
    "ЗАГЛАВНЫЕ БУКВЫ",
    "😄".repeat(10),
    "<@123>".repeat(5),
    "A" + "\u0301".repeat(6),
  ])
    assert.ok(new Detector().check("key", text, r));
  db.close();
});

import { renderText, emptyCommunity } from "../shared/modules";
import { eligible, publish, saveCommunity } from "../desktop/community";
import {
  Collection,
  PermissionFlagsBits as P,
  PermissionsBitField,
  ChannelType,
  type Guild,
  type Role,
} from "discord.js";
test("Подстановка не интерпретирует переменные в нике повторно", () => {
  assert.equal(
    renderText("{user} · {server} · {count}", "{count}", "$&", 25),
    "{count} · $& · 25",
  );
});
test("Роль проверяется до сохранения и повторно при публикации. Все виды панели.", async () => {
  const db = new Store(":memory:");
  db.execute({ type: "create", name: "A" });
  const scope = db.credentials.history.scope(1, "bot", "guild");
  const sent: any[] = [];
  const channel = {
    id: "chan",
    type: ChannelType.GuildText,
    permissionsFor: () => new PermissionsBitField(P.Administrator),
    send: async (data: unknown) => {
      sent.push(data);
      return { id: String(sent.length), react: async () => {} };
    },
  };
  const role = {
    editable: true,
    id: "role",
    name: "Игры",
    managed: false,
    permissions: new PermissionsBitField(),
    guild: {} as Guild,
  };
  const guild = {
    id: "guild",
    channels: { cache: new Collection([["chan", channel]]) },
    members: { me: {} },
    roles: { cache: new Collection([["role", role]]) },
  } as unknown as Guild;
  role.guild = guild;
  assert.ok(eligible(role as Role));
  role.editable = false;
  assert.equal(eligible(role as Role), false);
  role.editable = true;
  role.managed = true;
  assert.equal(eligible(role as Role), false);
  role.managed = false;
  assert.equal(eligible(role as Role), true);
  for (const mode of ["buttons", "menu", "reactions"] as const) {
    const c = { ...emptyCommunity, channel: "chan", roles: ["role"], mode };
    saveCommunity(guild, scope, c);
    assert.equal(scope.modules().community.panel, undefined);
    await publish(guild, scope);
    assert.equal(scope.modules().community.panel, String(sent.length));
    assert.deepEqual(sent.at(-1).allowedMentions.parse, []);
    assert.equal(sent.at(-1).components.length, mode === "reactions" ? 0 : 1);
  }
  role.permissions.add(P.ManageRoles);
  await assert.rejects(publish(guild, scope), /недоступна/);
  assert.equal(sent.length, 3);
  assert.equal(eligible(role as Role), false);
  db.close();
});
test("Возврат участника изолирован по серверу", () => {
  const db = new Store(":memory:");
  db.execute({ type: "create", name: "A" });
  const scope = db.credentials.history.scope(1, "bot", "guild");
  scope.remember("123", ["role"], "Ник");
  assert.equal(
    db.credentials.history.scope(1, "bot", "guild2").previous("123"),
    undefined,
  );
  assert.equal(scope.previous("123")?.nick, "Ник");
  scope.forgetMember("123");
  assert.equal(scope.previous("123"), undefined);
  db.close();
});

import { attachCommunity } from "../desktop/community";
import { EventEmitter } from "node:events";
import { Events, type Client } from "discord.js";
test("Приветствие и прощание без пингов, отключённые сообщения не отправляются", async () => {
  const db = new Store(":memory:");
  db.execute({ type: "create", name: "Test" });
  const history = db.credentials.history,
    scope = history.scope(1, "bot", "g");
  const sent: { content: string; allowedMentions: { parse: string[] } }[] = [];
  const channel = {
    type: ChannelType.GuildText,
    permissionsFor: () => new PermissionsBitField(P.Administrator),
    send: async (data: (typeof sent)[number]) => sent.push(data),
  };
  const client = Object.assign(new EventEmitter(), { user: { id: "bot" } });
  const guild = {
    id: "g",
    name: "Test",
    client,
    memberCount: 10,
    channels: { cache: new Map([["ch", channel]]) },
    members: { me: {} },
  };
  const member = {
    guild,
    id: "1",
    displayName: "@everyone",
    user: { bot: false },
  };
  attachCommunity(client as unknown as Client, history, 1, () => assert.fail());
  client.emit(Events.GuildMemberAdd, member);
  assert.equal(sent.length, 0);
  scope.saveModules(
    {
      ...scope.modules(),
      community: {
        ...emptyCommunity,
        channel: "ch",
        welcome: "Привет {user}",
        farewell: "Пока {user}",
      },
    },
    "test",
  );
  client.emit(Events.GuildMemberAdd, member);
  client.emit(Events.GuildMemberRemove, member);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(
    sent.map((x) => x.content),
    ["Привет @everyone", "Пока @everyone"],
  );
  assert.deepEqual(sent[0].allowedMentions.parse, []);
  db.close();
});
