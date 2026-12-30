import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../desktop/store";
import { groups, type Options } from "../shared/backup";
import { capture } from "../desktop/backupData";
import { decode, encode, read } from "../desktop/backupCodec";
import { apply } from "../desktop/restore";
import { Center } from "../desktop/backupCenter";
import { boot, recover } from "../desktop/recovery";
import { serverBackup, daily } from "../server/backup";
const options: Options = {
  groups,
  mode: "replace",
  project: 0,
  conflict: "take",
  name: "",
};
function setup(t: import("node:test").TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "dbm19-")),
    path = join(dir, "project.sqlite");
  const store = new Store(path),
    db = store.database;
  store.execute({ type: "create", name: "Альфа" });
  store.credentials.save(1, { id: "123", name: "bot", avatar: null }, "sealed");
  db.exec("INSERT INTO scores VALUES(1,'123','4','7','Nick',50,1,1)");
  const center = new Center(path, store, async (op) =>
    op === "seal" ? "sealed" : "example",
  );
  t.after(() => {
    try {
      store.close();
    } catch {}
    rmSync(dir, { recursive: true, force: true });
  });
  return { store, db, center, path };
}
test("Encrypted transfer restores sealed token on a fresh machine", async (t) => {
  const source = setup(t),
    dest = setup(t);
  const page = await source.center.handle({
    op: "create",
    groups,
    project: 0,
    password: "password",
    tokens: true,
    title: "PC",
  });
  dest.db.exec("DELETE FROM bots");
  const file = dest.center.put(read(page.items[0].file), "import");
  const task = { id: file.id, password: "password", options };
  const p = await dest.center.handle({ ...task, op: "preview" });
  await dest.center.handle({
    ...task,
    op: "restore",
    ticket: p.preview?.ticket,
  });
  assert.equal(dest.store.credentials.secret(1), "sealed");
  assert.ok(dest.center.items.some((x) => x.kind === "safety"));
});
test("First upgrade is protected and subsequent startup preserves the catalog", (t) => {
  const { store, path } = setup(t);
  store.close();
  for (let i = 0; i < 2; i++) {
    const opened = boot(path);
    try {
      const center = new Center(path, opened.store, async () => "");
      assert.equal(center.items.length, 1);
      assert.equal(center.items[0].kind, "upgrade");
      assert.equal(decode(read(center.items[0].file)).rows.scores[0].xp, 50);
    } finally {
      opened.store.close();
    }
  }
});
test("Archive encryption and corruption", (t) => {
  const { db } = setup(t),
    a = capture(db);
  assert.ok(!JSON.stringify(a).includes("sealed"));
  a.tokens = { "123": "testing" };
  assert.throws(() => encode(a));
  const b = encode(a, "password");
  assert.throws(() => decode(b, "wrong"));
  assert.equal(decode(b, "password").tokens?.["123"], "testing");
  b[66] ^= 1;
  assert.throws(() => decode(b, "password"));
});
test("Preview and rollback preserve data, merge is idempotent", (t) => {
  const { db, store } = setup(t),
    a = decode(encode(capture(db)));
  const xp = () =>
    db.prepare("SELECT xp FROM scores WHERE project=1").get()?.xp;
  db.exec("UPDATE scores SET xp=80");
  apply(db, a, options);
  assert.equal(xp(), 80);
  apply(db, a, { ...options, mode: "merge", conflict: "keep" }, true);
  assert.equal(xp(), 80);
  for (let i = 0; i < 2; i++)
    apply(db, a, { ...options, groups: ["levels"] }, true);
  assert.equal(xp(), 50);
  apply(db, a, options, true);
  assert.equal(store.credentials.secret(1), "sealed");
  apply(db, a, { ...options, mode: "new" }, true);
  assert.equal(store.execute({ type: "read" }).projects.length, 2);
  delete a.rows.scores[0].xp;
  assert.throws(() => apply(db, a, options, true));
  assert.equal(xp(), 50);
});
test("Retention and confirmation", async (t) => {
  const { center, db } = setup(t);
  center.policy.start = true;
  center.policy.keep = 1;
  center.tick("start");
  center.items[0].pin = true;
  center.tick("start");
  center.tick("start");
  assert.equal(center.items.length, 2);
  const task = { id: center.items[0].id, options, password: "" };
  const p = await center.handle({ ...task, op: "preview" });
  db.exec("UPDATE scores SET xp=60");
  await assert.rejects(
    center.handle({ ...task, op: "restore", ticket: p.preview?.ticket }),
  );
  const q = await center.handle({ ...task, op: "preview" });
  await center.handle({ ...task, op: "restore", ticket: q.preview?.ticket });
  assert.equal(center.items[0].kind, "safety");
});
test("Recover corrupt SQLite and preserve original", (t) => {
  const { path, db, store } = setup(t),
    a = capture(db);
  store.close();
  writeFileSync(path, "bad database");
  const state = boot(path);
  state.store.close();
  assert.ok(state.problem);
  const old = recover(path, a, options, new Map());
  assert.equal(readFileSync(old, "utf8"), "bad database");
  const result = boot(path);
  assert.equal(result.problem, "");
  result.store.close();
});
test("VPS daily, download, upload and confirmed restore", (t) => {
  const { store, path } = setup(t);
  serverBackup(path, { action: "enable", id: "" });
  daily(path, store);
  daily(path, store);
  const files = serverBackup(path, { action: "list", id: "" }).files;
  assert.equal(files.length, 1);
  const id = files[0].id;
  const { data } = serverBackup(path, { action: "download", id });
  assert.ok(data);
  serverBackup(path, { action: "upload", id, data });
  const ticket = serverBackup(path, { action: "preview", id }).preview?.ticket;
  serverBackup(path, { action: "restore", id, ticket });
  assert.equal(store.credentials.secret(1), "sealed");
});

test("Архив не переносит доверие SSH и не меняет локальный сервер бота", (t) => {
  const { db } = setup(t),
    dest = setup(t);
  db.exec("INSERT INTO vps VALUES(1,'local')");
  const a = capture(db);
  assert.equal(a.rows.vps.length, 0);
  a.rows.vps.push({ project: 1, data: "archive" });
  for (const mode of ["merge", "replace"] as const) {
    apply(db, a, { ...options, mode }, true);
    assert.equal(db.prepare("SELECT data FROM vps").get()?.data, "local");
    apply(dest.db, a, { ...options, mode }, true);
    assert.equal(dest.db.prepare("SELECT data FROM vps").get(), undefined);
  }
  assert.equal(db.prepare("PRAGMA secure_delete").get()?.secure_delete, 1);
});
test("В архив попадают только явно выбранные секреты известных ботов", (t) => {
  const { db } = setup(t),
    a = capture(db);
  a.tokens = { "123": "example" };
  assert.throws(() => encode(a, "        "));
  a.tokens = { "999": "other" };
  assert.throws(() => encode(a, "password"));
  delete a.tokens;
  a.rows.bots[0].secret = "sealed";
  assert.throws(() => encode(a));
});
test("Недоступность хранилища отменяет экспорт токенов", async (t) => {
  const { store, path } = setup(t);
  const c = new Center(path, store, async () => {
    throw Error("vault unavailable");
  });
  await assert.rejects(
    c.handle({
      op: "create",
      groups,
      project: 0,
      password: "password",
      tokens: true,
      title: "test",
    }),
    /vault unavailable/,
  );
  assert.equal(c.items.length, 0);
});

test("После смены подключения или токена нужен новый предпросмотр", async (t) => {
  const { center, db } = setup(t);
  const id = center.put(encode(capture(db)), "manual").id;
  const task = { id, options, password: "" };
  for (const sql of [
    "INSERT INTO vps VALUES(1,'local')",
    "UPDATE bots SET secret='changed'",
  ]) {
    const p = await center.handle({ ...task, op: "preview" });
    db.exec(sql);
    await assert.rejects(
      center.handle({ ...task, op: "restore", ticket: p.preview?.ticket }),
      /Данные изменились/,
    );
  }
});

test("После аварии SQLite отменяет незавершённую запись без потери профиля", (t) => {
  const { store, path } = setup(t);
  store.close();
  const child = require("node:child_process").spawnSync(
    process.execPath,
    [
      "-e",
      `
 const db=new (require("node:sqlite").DatabaseSync)(process.argv[1]);
 db.exec("PRAGMA journal_mode=DELETE;PRAGMA cache_size=3;BEGIN IMMEDIATE;UPDATE projects SET name='partial';CREATE TABLE unfinished(x);INSERT INTO unfinished VALUES(zeroblob(2097152));");
 process.stdout.write("written");
 process.kill(process.pid,"SIGKILL");
 `,
      path,
    ],
    { windowsHide: true, encoding: "utf8" },
  );
  assert.ok(
    require("node:fs").existsSync(path + "-journal"),
    String(child.stderr),
  );
  const result = boot(path);
  try {
    assert.equal(result.problem, "");
    assert.equal(
      result.store.execute({ type: "read" }).projects[0].name,
      "Альфа",
    );
    assert.equal(
      result.store.database
        .prepare("SELECT name FROM sqlite_master WHERE name='unfinished'")
        .get(),
      undefined,
    );
    assert.ok(result.store.credentials.find(1));
  } finally {
    result.store.close();
  }
});
