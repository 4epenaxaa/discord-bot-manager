import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { VpsProfiles, inspect, normalize } from "../desktop/vps";
const key =
  "ssh-ed25519 " +
  Buffer.concat([
    Buffer.from("0000000b7373682d6564323535313900000020", "hex"),
    Buffer.alloc(32, 42),
  ]).toString("base64");
const host = {
  host: "vps.example",
  user: "alice",
  port: 22,
  instance: "main",
  key,
};
test("Проверка полей SSH и отбрасывание комментария ключа", () => {
  assert.equal(normalize({ ...host, key: key + " root@vps" }).key, key);
  for (const patch of [
    { host: "-oProxyCommand=x" },
    { host: "https://site" },
    { port: 0 },
    { port: 65536 },
    { user: "bob -v" },
    { instance: "x;id" },
    { key: "PRIVATE KEY" },
    { key: key + "\n" + key },
  ])
    assert.throws(() => normalize({ ...host, ...patch }));
});
test("SSH использует закреплённый ключ и удаляет временный файл", async () => {
  let folder = "";
  const result = await inspect(host, async (args, cwd) => {
    folder = cwd;
    assert.equal(
      readFileSync(join(cwd, "known_hosts"), "utf8"),
      "dbm-vps " + key + "\n",
    );
    for (const value of [
      "StrictHostKeyChecking=yes",
      "BatchMode=yes",
      "IdentityFile=none",
      "ForwardAgent=no",
      "HostKeyAlias=dbm-vps",
    ])
      assert.ok(args.includes(value));
    assert.match(args.at(-1)!, /systemctl is-active dbm@main.service/);
    return { stdout: "DBM_CHECK\nUbuntu 22.04\nv22.23.4\nyes\nactive\nyes\n" };
  });
  assert.equal(existsSync(folder), false);
  assert.equal(result.service, "active");
  assert.equal(result.npm, true);
  assert.match(result.fingerprint, /^SHA256:/);
  await assert.rejects(
    inspect(host, async () => {
      throw { stderr: "Host key verification failed. secret" };
    }),
    /Ключ сервера/,
  );
});
test("Сбой подключения не заменяет профиль, удаление изолировано", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "PRAGMA foreign_keys=ON;CREATE TABLE projects(id INTEGER PRIMARY KEY);INSERT INTO projects VALUES(1),(2)",
  );
  const profiles = new VpsProfiles(db, async (h) => {
    if (h.port !== 22) throw Error("offline");
    return {
      node: "missing",
      os: "Ubuntu",
      systemd: true,
      service: "inactive",
      fingerprint: "test",
    };
  });
  const project = 1;
  const req = { project, type: "check" as const, host };
  const pending = profiles.handle(req);
  assert.throws(() => profiles.assertIdle(project));
  await pending;
  await assert.rejects(
    profiles.handle({ ...req, host: { ...host, port: 23 } }),
  );
  assert.deepEqual(
    (await profiles.handle({ project, type: "read" })).host,
    host,
  );
  assert.deepEqual(await profiles.handle({ project: 2, type: "read" }), {});
  await profiles.handle({ type: "forget", project });
  assert.deepEqual(await profiles.handle({ project, type: "read" }), {});
  await profiles.handle(req);
  db.exec("DELETE FROM projects");
  assert.equal(db.prepare("SELECT * FROM vps").get(), undefined);
  db.close();
});

test("Блокировка запуска сохраняется при повторном открытии профиля", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE projects(id INTEGER PRIMARY KEY);INSERT INTO projects VALUES(1)",
  );
  const probe = async () => ({
    node: "missing",
    os: "Ubuntu",
    systemd: true,
    service: "inactive",
    fingerprint: "test",
  });
  const first = new VpsProfiles(db, probe);
  await first.handle({ project: 1, type: "check", host });
  first.reserve(1);
  const reopened = new VpsProfiles(db, probe);
  assert.equal(
    (await reopened.handle({ project: 1, type: "read" })).reserved,
    true,
  );
  await assert.rejects(reopened.handle({ project: 1, type: "forget" }));
  await assert.rejects(
    reopened.handle({
      project: 1,
      type: "check",
      host: { ...host, instance: "other" },
    }),
  );
  await assert.rejects(
    reopened.handle(
      {
        project: 1,
        type: "operate",
        host: { ...host, user: "another" },
        action: "install",
        delegated: false,
      },
      async () => assert.fail("wrong destination"),
    ),
  );
  await reopened.handle({ project: 1, type: "release" });
  assert.equal(reopened.reserved(1), false);
  db.close();
});

import { canInstall } from "../shared/vps";
test("Установка требует Node, npm и systemd", () => {
  const info = {
    node: "v22.23.4",
    os: "Ubuntu",
    systemd: true,
    npm: true,
    service: "inactive",
    fingerprint: "test",
  };
  assert.ok(canInstall(info));
  for (const patch of [
    { node: "missing" },
    { node: "v20.1.0" },
    { node: "v22.5.0" },
    { npm: false },
    { systemd: false },
  ])
    assert.equal(canInstall({ ...info, ...patch }), false);
});
