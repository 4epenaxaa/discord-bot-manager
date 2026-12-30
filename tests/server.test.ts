import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventEmitter } from "node:events";
import type { Client } from "discord.js";
import { exportProject } from "../server/export";
import { serve, failureCode } from "../server/main";
import { initialJournal } from "../shared/journal";
import { Store } from "../desktop/store";

test("Экспортирует только выбранный проект, запускает нужного бота и останавливается по сигналу", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dbm-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, "source.sqlite"),
    target = join(dir, "project.sqlite");
  const id = "123456789012345678",
    token = "x".repeat(55);
  const db = new Store(source);
  for (const name of ["excluded-project", "test"]) {
    const project = db.execute({ type: "create", name }).selected!;
    db.credentials.save(
      project,
      { id: project === 2 ? id : "123456789012345679", name, avatar: null },
      "vault-secret",
    );
  }
  const music = db.credentials.music.settings(2, id, "g");
  music.data.dj = "dj";
  music.save();
  music.library.save("owner", "songs", ["https://example.org/song.wav"]);
  music.plays.add({ title: "Song" }, 2100);
  const scope = db.credentials.history.scope(2, id, "g");
  scope.state(
    "commands16",
    JSON.stringify({ rules: { ping: { enabled: false } } }),
  );
  scope.usage.start("abc", "ping", "u", "c", 1);
  scope.usage.finish("abc", "ok", "", 2);
  scope.people.put("lease", "test", { role: "r", user: "u" }, 500);
  scope.studio.put(
    "template",
    "demo",
    { content: "Привет", cards: [], attachments: [], controls: [] },
    "Первый",
  );
  scope.scores.change("a", "A", 744, "set", 1, 0);
  scope.configure({ enabled: true, auto: false, days: 30, ttl: 3 });
  scope.state("lock:channel", "inherit");
  scope.scores.setBanner("a", "personal");
  scope.stats.add(12345, "a", "c", { messages: 1 }, "msg:1", "Имя");
  scope.voiceTime.add([{ id: "a", channel: "c", from: 1, to: 12346 }]);
  db.credentials.history.publications.add(2, id, "g", {
    files: [Buffer.from("89504e470d0a1a0a", "hex")],
    content: "hello",
    channel: "c",
    period: "week",
    due: Date.now() + 60000,
    zone: "UTC",
  });
  await db.credentials.feeds.save(
    [2, id, "g"],
    "vk",
    { token: "vk-secret" },
    async (_, v) => v,
  );

  scope.saveModules(
    {
      ...scope.modules(),
      journal: { ...initialJournal, enabled: true },
      ranking: { ...scope.modules().ranking, enabled: true },
    },
    "test",
  );
  db.database
    .prepare(
      "INSERT INTO journal(project,bot,guild,event,created,category,kind,bytes,media) VALUES(2,?,'g','demo',1,'messages','demo',4,?)",
    )
    .run(id, Buffer.from("data"));
  db.close();
  assert.throws(() => exportProject(source, 3, target));
  exportProject(source, 2, target);
  assert.throws(() => exportProject(source, 2, target));
  const copy = new Store(target);
  assert.equal(copy.credentials.feeds.list([1, id, "g"]).accounts.vk, false);
  assert.equal(readFileSync(target).includes(Buffer.from("vk-secret")), false);
  assert.equal(
    Buffer.from(
      copy.database.prepare("SELECT media FROM journal").get()
        ?.media as Uint8Array,
    ).toString(),
    "data",
  );
  const importedMusic = copy.credentials.music.settings(1, id, "g");
  assert.equal(importedMusic.data.dj, "dj");
  assert.equal(importedMusic.plays.summary().total, 2100);
  assert.equal(importedMusic.library.get("owner", "songs").length, 1);
  const imported = copy.credentials.history.scope(1, id, "g");
  assert.equal(imported.people.get("lease", "test")?.due, 500);
  assert.equal(
    JSON.parse(imported.state("commands16")!).rules.ping.enabled,
    false,
  );
  assert.equal(imported.usage.recent(0, "ping").length, 1);
  assert.equal(imported.studio.get("template", "demo")?.doc.content, "Привет");
  assert.equal(
    copy.credentials.history.publications.list(1, id, "g")[0].content,
    "hello",
  );
  assert.equal(imported.modules().journal?.enabled, true);
  assert.equal(imported.policy().ttl, 3);
  assert.equal(imported.state("lock:channel"), "inherit");
  assert.equal(imported.scores.get("a")?.xp, 744);
  assert.equal(imported.voiceTime.total("a"), 12345);
  imported.stats.add(12345, "a", "c", { messages: 1 }, "msg:1");
  assert.equal([...imported.stats.rows(0, 1)][0].messages, 1);
  assert.equal(imported.stats.people()[0].name, "Имя");
  assert.equal(imported.scores.banner("a"), "personal");
  assert.equal(imported.modules().ranking.enabled, true);
  copy.close();
  const control = new AbortController();
  let stopped = false;
  const mock = (id: string) => async () =>
    Response.json({ id, username: "Mira", bot: true });
  await assert.rejects(
    serve(
      target,
      token,
      control.signal,
      async () => assert.fail("wrong bot"),
      mock("123456789012345679"),
    ),
    /отвяжите/,
  );
  const client = Object.assign(new EventEmitter(), {
    ws: { ping: 1 },
    guilds: { cache: [] },
    isReady: () => true,
    login: async (value: string) => {
      assert.equal(value, token);
      control.abort();
    },
    destroy: async () => {
      stopped = true;
    },
  });
  await serve(
    target,
    token,
    control.signal,
    async () => client as unknown as Client,
    mock(id),
  );
  assert.equal(stopped, true);
  const contents = readFileSync(target);
  for (const value of ["excluded-project", "vault-secret", token])
    assert.equal(contents.includes(value), false);
});

test("Безопасная причина ошибки запуска", () => {
  assert.equal(failureCode(Error("Discord отклонил токен.")), "token");
  assert.equal(failureCode(Error("Discord недоступен.")), "network");
  assert.equal(failureCode(Error("test-only-secret")), "unknown");
});

import {
  serveTransfer,
  snapshot,
  signature,
  baseline,
  replaceData,
  type Transfer,
} from "../desktop/handoff";
import { switchData, pendingPush } from "../desktop/switchData";
import { decode } from "../desktop/backupCodec";

test("Переключение VPS → ПК → VPS, повтор, конфликт и отказ связи", async (t) => {
  const pc = new Store(":memory:"),
    vps = new Store(":memory:");
  t.after(() => {
    pc.close();
    vps.close();
  });
  const bot = "123456789012345678";
  pc.execute({ type: "create", name: "другой" });
  for (const [db, id] of [
    [pc, 2],
    [vps, 1],
  ] as const) {
    db.execute({ type: "create", name: "основной" });
    db.credentials.save(
      id,
      { id: bot, name: "test", avatar: null },
      id === 2 ? "local-secret" : "remote-secret",
    );
    db.database
      .prepare(
        "INSERT INTO music_route(project,bot,guild,name) VALUES(?,?, 'g',?)",
      )
      .run(id, bot, "host" + id);
  }
  pc.database.exec(
    "INSERT INTO scores VALUES(1,'other','g','u','unrelated',1,0,0)",
  );
  const copies: Buffer[] = [];
  const backup = (data: Buffer) => {
    copies.push(data);
  };
  const hash = (s: Store, id: number) =>
    signature(snapshot(s.database, id, bot));
  const send = async (task: Transfer) => {
    const receipt = serveTransfer(vps.database, task, backup);
    return {
      bot,
      role: "owner" as const,
      discord: false,
      state:
        task.direction === "pull" || receipt.conflict ? "inactive" : "active",
      receipt,
    };
  };
  const sync = (d: "pull" | "push", accept?: string) =>
    switchData(pc, 2, d, accept, backup, send);
  baseline(pc.database, 2, bot, hash(pc, 2));
  pc.vps.reserve(2);
  vps.database
    .prepare("INSERT INTO scores VALUES(1,?,'g','u','test',120,0,0)")
    .run(bot);
  vps.database
    .prepare(
      "INSERT INTO journal(project,bot,guild,event,created,category,kind,bytes,media) VALUES(1,?,'g','e',1,'messages','test',4,?)",
    )
    .run(bot, Buffer.from("data"));
  vps.credentials.history
    .scope(1, bot, "g")
    .stats.add(Date.now(), "u", "c", { messages: 2, voice: 60000 });
  assert.equal((await sync("pull")).synced, "pull");
  assert.equal(pc.vps.reserved(2), false);
  assert.equal(hash(pc, 2), hash(vps, 1));
  assert.equal(
    pc.database.prepare("SELECT xp FROM scores WHERE project=1").get()?.xp,
    1,
  );
  pc.database.exec("UPDATE scores SET xp=160 WHERE project=2");
  assert.equal((await sync("push")).synced, "push");
  assert.equal(vps.database.prepare("SELECT xp FROM scores").get()?.xp, 160);
  assert.equal(pc.vps.reserved(2), true);
  assert.equal(pc.credentials.secret(2), "local-secret");
  assert.equal(vps.credentials.secret(1), "remote-secret");
  assert.equal(
    vps.database.prepare("SELECT name FROM music_route").get()?.name,
    "host1",
  );
  assert.equal(copies.length, 2);
  assert.ok(
    copies.every((b) => !JSON.stringify(decode(b)).includes("-secret")),
  );
  await sync("pull");
  assert.equal(copies.length, 2);
  vps.database.exec("UPDATE scores SET xp=999");
  pc.database.exec("UPDATE scores SET xp=230 WHERE project=2");
  const conflict = (await sync("push")).syncConflict!;
  assert.equal(conflict.direction, "push");
  assert.equal(vps.database.prepare("SELECT xp FROM scores").get()?.xp, 999);
  vps.database.exec("UPDATE scores SET xp=1000");
  assert.ok((await sync("push", conflict.vps)).syncConflict);
  await sync("pull", conflict.pc);
  assert.equal(
    pc.database.prepare("SELECT xp FROM scores WHERE project=2").get()?.xp,
    1000,
  );
  assert.equal(
    pc.database.prepare("SELECT count(*) n FROM journal").get()?.n,
    1,
  );
  const old = hash(pc, 2);
  const broken = snapshot(vps.database, 1, bot);
  delete broken.rows.scores[0].xp;
  assert.throws(() => replaceData(pc.database, 2, bot, broken, old, backup));
  assert.equal(hash(pc, 2), old);
  await assert.rejects(
    switchData(pc, 2, "push", undefined, backup, async () => {
      throw Error("SSH");
    }),
  );
  assert.ok(pendingPush(pc.database, 2, bot));
  assert.ok(pc.vps.reserved(2));
  await sync("push");
  assert.ok(!pendingPush(pc.database, 2, bot));
  await assert.rejects(
    switchData(pc, 2, "pull", undefined, backup, async (task) => ({
      ...(await send(task)),
      bot: "another",
    })),
  );
  assert.ok(pc.vps.reserved(2));
});
