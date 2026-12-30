import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { EventEmitter } from "node:events";
import {
  Events,
  AuditLogEvent as A,
  PermissionFlagsBits as P,
  type Guild,
  type GuildAuditLogsEntry,
  type Client,
  type VoiceState,
} from "discord.js";
import { Store } from "../desktop/store";
import {
  initialJournal,
  validateJournal,
  type JournalConfig,
  type Entry,
} from "../shared/journal";
import { adminEvents, collect, inviter, Sessions } from "../desktop/collector";
import { Alerts, classify } from "../desktop/journalAlerts";
import { auditPost } from "../desktop/journalDelivery";
import { exportRows, saveNew } from "../desktop/journalExport";
import { download } from "../desktop/journalArchive";
const enabled = { ...initialJournal, enabled: true };
function event(n: number): Entry {
  return {
    category: "messages",
    kind: "Удаление",
    event: "e" + n,
    actor: "111",
    target: "222",
    role: "333",
    channel: "444",
    created: Date.now(),
    before: "Секрет " + n,
  };
}
function temp(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "journal-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function fixture(t: TestContext) {
  const store = new Store(":memory:");
  t.after(() => store.close());
  store.execute({ type: "create", name: "audit" });
  const h = store.credentials.history,
    s = h.scope(1, "b", "g");
  return { h, s, j: s.journal };
}
test("Изоляция, запрет хранения текста по умолчанию и повторная доставка события", (t) => {
  const { j, h } = fixture(t);
  assert.ok(!j.add(initialJournal, event(1)));
  assert.ok(j.add(enabled, event(1)));
  assert.ok(!j.add(enabled, event(1)));
  assert.equal(j.page({ text: "секрет" }).rows.length, 0);
  assert.equal(h.scope(1, "b", "other").journal.page({}).rows.length, 0);
  assert.equal(h.scope(1, "c", "g").journal.page({}).rows.length, 0);
  assert.equal(j.page({}).rows[0].before, null);
});
test("Исключения и собственные каналы логов не создают петлю", (t) => {
  const { j } = fixture(t);
  for (const c of [
    { excludeUsers: ["111"] },
    { excludeUsers: ["222"] },
    { excludeRoles: ["333"] },
    { excludeChannels: ["444"] },
    { routes: { roles: "444" } },
    { alarms: { admin: { count: 1, seconds: 10, channel: "444" } } },
  ])
    assert.equal(j.add({ ...enabled, ...c }, event(1)), false);
  assert.throws(() => validateJournal({ ...enabled, maxMB: 0 }));
  assert.throws(() =>
    validateJournal({
      ...enabled,
      alarms: { bot: { count: 0, seconds: 1, channel: "" } },
    }),
  );
});
test("Поиск кириллицы и курсор при параллельной записи", (t) => {
  const { j } = fixture(t);
  for (let i = 0; i < 60; i++) j.add({ ...enabled, text: true }, event(i));
  const filter = {
    kind: "удал",
    role: "333",
    actor: "111",
    user: "222",
    channel: "444",
    text: "сЕКРет",
  };
  const first = j.page(filter);
  assert.equal(first.rows.length, 25);
  assert.ok(first.more);
  j.add({ ...enabled, text: true }, event(61));
  const second = j.page({ ...filter, before: first.rows.at(-1)!.seq });
  assert.equal(second.rows[0].event, "e34");
  assert.equal(j.page({ from: Date.now() + 10000 }).rows.length, 0);
  assert.equal(j.page({ text: "%' OR 1=1" }).rows.length, 0);
});
test("Срок категории и ручная очистка независимы от нарушений", (t) => {
  const { j, s } = fixture(t);
  s.record({
    event: "warn1",
    action: "warn",
    actor: "m",
    target: "u",
    created: Date.now(),
    reason: "ok",
  });
  j.add(enabled, event(1));
  j.add(enabled, { ...event(2), category: "voice" });
  j.cleanup(
    { ...enabled, perGroup: { messages: 7, voice: 0 } },
    Date.now() + 40 * 86400000,
  );
  assert.deepEqual(j.page({}).counts, { voice: 1 });
  assert.equal(j.clear("voice"), 1);
  assert.equal(j.page({}).bytes, 0);
  assert.equal(s.warnings("u"), 1);
});
test("Квота включает вложения и не позволяет читать файлы другого сервера", (t) => {
  const { j, h } = fixture(t);
  const c = { ...enabled, files: true, maxMB: 1 };
  for (let i = 1; i <= 2; i++) {
    j.add(c, event(i));
    j.saveFile(c, "e" + i, "x", Buffer.alloc(600000));
  }
  const p = j.page({});
  assert.equal(p.rows.length, 1);
  assert.equal(p.rows[0].event, "e2");
  assert.ok(p.bytes < 1048576);
  assert.equal(j.file(p.rows[0].seq)?.length, 600000);
  assert.ok(!h.scope(1, "b", "other").journal.file(p.rows[0].seq));
  j.clear();
  j.add(c, event(3));
  assert.ok(j.page({}).bytes < 1000);
});
test("Принимаются только вложения Discord с ограниченным размером", async () => {
  const signal = new AbortController().signal;
  for (const url of [
    "https://example.org/a",
    "https://cdn.discordapp.com/not-attachment",
    "http://cdn.discordapp.com/attachments/a",
  ])
    await assert.rejects(download({ name: "x", url, size: 42 }, signal));
});
test("Миграция 0.11, сохранение очереди после перезапуска, приоритет тревог", (t) => {
  const path = join(temp(t), "manager.sqlite");
  const old = new DatabaseSync(path);
  old.exec(
    "CREATE TABLE projects(id INTEGER PRIMARY KEY,name TEXT NOT NULL UNIQUE);INSERT INTO projects VALUES(1,'old');CREATE TABLE modules(project INTEGER,bot TEXT,guild TEXT,data TEXT,PRIMARY KEY(project,bot,guild));INSERT INTO modules VALUES(1,'b','g','{}')",
  );
  old.close();
  const db = new Store(path);
  const j = db.credentials.history.scope(1, "b", "g").journal;
  j.add(enabled, event(1), "777");
  j.add(enabled, { ...event(2), category: "security" }, "777");
  db.close();
  const db2 = new Store(path);
  try {
    const h = db2.credentials.history,
      s = h.scope(1, "b", "g");
    assert.equal(s.modules().journal, undefined);
    const row = h.nextEntry(1, "b")!;
    assert.equal(row.event, "e2");
    s.journal.setDelivery(Number(row.seq), 2, Date.now() + 60000);
    assert.equal(h.nextEntry(1, "b")?.event, "e1");
    s.journal.cancelPending();
    assert.equal(h.nextEntry(1, "b"), undefined);
  } finally {
    db2.close();
  }
});
test("Экспорт всей выборки порциями, экранирование CSV и запрет перезаписи", async (t) => {
  const { j } = fixture(t);
  for (let i = 0; i < 9; i++)
    j.add(enabled, { ...event(i), detail: '=SUM(1;2) "x"' });
  const path = join(temp(t), "events.json");
  await saveNew(path, async (append) => {
    assert.equal(
      await exportRows("json", {}, async (f) => j.rows(f, 3), append),
      9,
    );
  });
  assert.equal(JSON.parse(readFileSync(path, "utf8")).length, 9);
  await assert.rejects(saveNew(path, async () => {}));
  let csv = "";
  await exportRows(
    "csv",
    {},
    async (f) => j.rows(f, 4),
    async (s) => {
      csv += s;
    },
  );
  assert.ok(csv.includes("'=SUM"));
  assert.ok(csv.includes('""x""'));
});
test("Обработка ролей, пользовательских прав и прав администратора", () => {
  const e = {
    id: "e",
    action: A.RoleUpdate,
    changes: [{ key: "permissions", old: "0", new: String(P.Administrator) }],
    targetId: "123",
    executorId: "456",
    createdTimestamp: 123,
  } as unknown as GuildAuditLogsEntry;
  const row = adminEvents(e)[0];
  assert.match(row.detail!, /Administrator/);
  assert.equal(row.role, "123");
  assert.deepEqual(classify(e, {} as Guild, row), ["permissions", "admin"]);
  const member = {
    ...e,
    action: A.MemberRoleUpdate,
    changes: [
      {
        key: "$add",
        new: [
          { name: "A", id: "1" },
          { name: "B", id: "2" },
        ],
      },
    ],
  } as unknown as GuildAuditLogsEntry;
  assert.equal(adminEvents(member).length, 2);
});
test("Порог оповещений раздельный для исполнителей и серверов", () => {
  const a = new Alerts(),
    c: JournalConfig = {
      ...enabled,
      alarms: { kicks: { channel: "5", count: 2, seconds: 5 } },
    };
  const row: Entry = { ...event(1), risks: ["kicks"] };
  assert.equal(a.check("g", c, row, 1).length, 0);
  assert.equal(a.check("b", c, row, 2).length, 0);
  assert.equal(a.check("g", c, { ...row, actor: "other" }, 3).length, 0);
  assert.equal(a.check("g", c, row, 5001).length, 0);
  assert.equal(a.check("g", c, row, 5002)[0].dest, "5");
  assert.equal(a.check("g", c, row, 5003).length, 0);
});
test("Голосовые сессии отделяют перемещение, выход и разрыв связи", () => {
  const sessions = new Sessions();
  const voice = (channelId: string | null, selfMute = false) =>
    ({ id: "u", guild: { id: "g" }, channelId, selfMute }) as VoiceState;
  sessions.update(voice(null), voice("a"), 0);
  assert.equal(
    sessions.update(voice("a"), voice("a", true), 1000)[0].detail,
    "Да",
  );
  assert.match(sessions.update(voice("a"), voice("b"), 4000)[0].detail!, /4 с/);
  assert.match(
    sessions.update(voice("b"), voice(null), 7000)[0].detail!,
    /3 с/,
  );
  sessions.clear();
  assert.match(
    sessions.update(voice("a"), voice(null), 9000)[0].detail!,
    /неизвестно/,
  );
});
test("Неоднозначное приглашение не приписывается участнику", () => {
  const before = new Map([
      ["a", 1],
      ["b", 2],
    ]),
    after = new Map([
      ["a", { uses: 2, id: "1" }],
      ["b", { uses: 2, id: "2" }],
    ]);
  assert.equal(inviter(before, after), "1");
  after.get("b")!.uses++;
  assert.equal(inviter(before, after), undefined);
});
test("Имитация Discord: правка, удаление, неизвестный исполнитель и отсутствие пингов", (t) => {
  const { h, s, j } = fixture(t);
  s.saveModules(
    { ...s.modules(), journal: { ...enabled, text: true } },
    "test",
  );
  const client = Object.assign(new EventEmitter(), { user: { id: "b" } });
  const guild = {
    id: "g",
    client,
    members: { cache: new Map() },
    channels: { cache: new Map() },
  };
  const end = collect(client as unknown as Client, h, 1, assert.fail, () => {});
  const m = {
    id: "m",
    channelId: "c",
    guild,
    author: { id: "u" },
    content: "@everyone",
    attachments: new Map(),
  };
  client.emit(Events.MessageUpdate, m, {
    ...m,
    content: "после",
    editedTimestamp: 100,
  });
  client.emit(Events.MessageDelete, m);
  client.emit(Events.MessageDelete, m);
  const p = j.page({});
  assert.equal(p.rows.length, 2);
  assert.equal(p.rows[1].after, "после");
  const post = auditPost(p.rows[0], true);
  assert.deepEqual(post.allowedMentions.parse, []);
  assert.match(JSON.stringify(post), /Неизвестно/);
  assert.ok(!JSON.stringify(post).includes("@everyone"));
  end();
  client.emit(Events.MessageDelete, { ...m, id: "n" });
  assert.equal(j.page({}).rows.length, 2);
});

test("Пропуск данных из исключённого канала при переходе и локальное хранение оригинала", (t) => {
  const { h, s, j } = fixture(t);
  const c = {
    ...enabled,
    text: true,
    excludeChannels: ["hidden"],
    routes: { messages: "99" },
  };
  s.saveModules({ ...s.modules(), journal: c }, "test");
  const client = Object.assign(new EventEmitter(), { user: { id: "b" } });
  const guild = {
    id: "g",
    client,
    members: { cache: new Map() },
    channels: { cache: new Map() },
  };
  const end = collect(client as unknown as Client, h, 1, assert.fail, () => {});
  const m = {
    id: "123",
    channelId: "c",
    guild,
    author: { id: "u", username: "логин" },
    member: { displayName: "Ник" },
    content: "до",
    attachments: new Map(),
  };
  client.emit(Events.MessageCreate, m);
  assert.equal(j.page({}).pending, 0);
  client.emit(Events.MessageUpdate, m, {
    ...m,
    content: "после",
    editedTimestamp: 100,
  });
  client.emit(Events.MessageDelete, { ...m, content: null, author: null });
  const latest = j.rows({}, 1)[0];
  assert.equal(latest.before, "после");
  assert.equal(latest.target, "u");
  assert.equal(latest.authorName, "Ник");
  assert.equal(j.rows({ text: "ник" }, 10).length, 3);
  const from = { guild, id: "a", channelId: "hidden" };
  client.emit(Events.VoiceStateUpdate, from, { ...from, channelId: "other" });
  assert.equal(j.page({ category: "voice" }).rows.length, 0);
  end();
});

import { attachDelivery } from "../desktop/journalDelivery";
import { ChannelType } from "discord.js";
test("Доставка в заданный канал, повтор без смены nonce и остановка очереди", async (t) => {
  const { h, s, j } = fixture(t);
  const c = { ...enabled, routes: { messages: "77" } };
  s.saveModules({ ...s.modules(), journal: c }, "test");
  const nonces: string[] = [];
  const channel = {
    type: ChannelType.GuildText,
    permissionsFor: () => ({ has: () => true }),
    send: async (data: { nonce: string }) => {
      nonces.push(data.nonce);
      if (nonces.length === 1) throw Error("temporary");
    },
  };
  const guild = {
    members: { me: {} },
    channels: { cache: new Map([["77", channel]]) },
  };
  const client = {
    user: { id: "b" },
    isReady: () => true,
    guilds: { cache: new Map([["g", guild]]) },
  } as unknown as Client;
  const now = Date.now();
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now });
  j.add(c, event(1));
  const stop = attachDelivery(client, h, 1, assert.fail);
  async function tick(n: number) {
    t.mock.timers.tick(n);
    await new Promise((r) => setImmediate(r));
  }
  try {
    await tick(1250);
    assert.equal(j.page({}).rows[0].delivery, 2);
    await tick(2500);
    assert.equal(nonces.length, 1);
    await tick(10000);
    assert.equal(j.page({}).pending, 0);
    assert.equal(nonces.length, 2);
    assert.equal(nonces[0], nonces[1]);
    stop();
    j.add(c, event(2));
    await tick(5000);
    assert.equal(nonces.length, 2);
  } finally {
    stop();
  }
});
test("Исключения аудита действуют на локальные нарушения, не меняя счётчик", (t) => {
  const { s, j } = fixture(t);
  s.saveModules(
    { ...s.modules(), journal: { ...enabled, excludeChannels: ["444"] } },
    "test",
  );
  s.record(
    {
      event: "f",
      action: "filter",
      actor: "bot",
      target: "u",
      reason: "spam",
      created: Date.now(),
    },
    { channel: "444" },
  );
  assert.equal(j.page({}).rows.length, 0);
  assert.equal(s.cases("u").length, 1);
});

import { restoreMessage } from "../desktop/journalMessage";
test("restore only original missing text in the current guild", async (t) => {
  const { s, j } = fixture(t),
    c = { ...enabled, text: true };
  s.saveModules({ ...s.modules(), journal: c }, "test");
  j.add(c, { ...event(3), event: "msg:123", after: "" });
  const seq = j.rows({}, 1)[0].seq;
  let ready = false,
    editedTimestamp = 100;
  const channel = {
    isTextBased: () => true,
    messages: {
      fetch: async () => ({
        author: { id: "222", username: "Аня" },
        content: "Привет",
        editedTimestamp,
      }),
    },
  };
  const guild = {
    channels: { cache: new Map([["444", channel]]) },
    client: { options: { intents: { has: () => ready } } },
  } as unknown as Guild;
  await assert.rejects(restoreMessage(guild, s, seq), /Intent/);
  ready = true;
  await assert.rejects(restoreMessage(guild, s, seq), /изменено/);
  editedTimestamp = 0;
  await restoreMessage(guild, s, seq);
  assert.equal(j.previous("123")?.text, "Привет");
  assert.equal(j.previous("123")?.authorName, "Аня");
  await assert.rejects(restoreMessage(guild, s, seq));
});

test("Обзор получает четыре последних события без текста и чужих записей", (t) => {
  const { j, h } = fixture(t);
  for (let i = 1; i <= 6; i++)
    j.add({ ...enabled, text: true }, { ...event(i), kind: String(i) });
  h.scope(1, "b", "other").journal.add(enabled, event(7));
  const rows = j.recentEvents();
  assert.deepEqual(
    rows.map((r) => r.kind),
    ["6", "5", "4", "3"],
  );
  assert.deepEqual(Object.keys(rows[0]).sort(), [
    "authorName",
    "category",
    "created",
    "kind",
    "seq",
  ]);
});
