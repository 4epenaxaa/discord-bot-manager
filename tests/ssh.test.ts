import test from "node:test";
import assert from "node:assert/strict";
import { Server, utils } from "ssh2";
import { executeSSH, identify } from "../desktop/ssh";
import { VpsProfiles } from "../desktop/vps";
import { DatabaseSync } from "node:sqlite";

test(
  "Локальный SSH · проверка отпечатка, пароль, файл ключа и изоляция профиля",
  { timeout: 15000 },
  async (t) => {
    const keys = utils.generateKeyPairSync("ed25519");
    const client = utils.generateKeyPairSync("ed25519", {
      rounds: 16,
      cipher: "aes256-ctr",
      passphrase: "test-passphrase",
    });
    const methods: string[] = [];
    const server = new Server({ hostKeys: [keys.private] }, (c) => {
      c.on("error", () => {});
      c.on("authentication", (ctx) => {
        methods.push(ctx.method);
        if (ctx.method === "password" && ctx.password === "test-password")
          return ctx.accept();
        if (
          ctx.method === "publickey" &&
          ctx.key.data.toString("base64") === client.public.split(" ")[1]
        )
          return ctx.accept();
        ctx.reject(["password", "publickey"]);
      });
      c.on("ready", () =>
        c.on("session", (accept) =>
          accept().on("exec", (start, _, info) => {
            const stream = start();
            let data = "";
            stream.on("data", (part: Buffer) => (data += part.toString()));
            stream.on("end", () => {
              stream.write(
                info.command === "echo-test"
                  ? data
                  : "DBM_CHECK\nUbuntu\nv22.23.4\nyes\nactive\nyes\n",
              );
              stream.exit(0);
              stream.end();
            });
          }),
        ),
      );
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    t.after(() => {
      server.close();
    });
    const host = {
      host: "127.0.0.1",
      user: "test",
      port: (server.address() as import("node:net").AddressInfo).port,
      key: "",
      instance: "main",
    };
    host.key = await identify(host);
    assert.equal(host.key, keys.public.trim());
    assert.equal(methods.length, 0);
    const login = { method: "password" as const, password: "test-password" };
    await assert.rejects(
      executeSSH({ ...host, key: client.public.trim() }, login, "check"),
      /Ключ сервера/,
    );
    assert.equal(methods.length, 0);
    const db = new DatabaseSync(":memory:");
    db.exec(
      "CREATE TABLE projects(id INTEGER PRIMARY KEY);INSERT INTO projects VALUES(1)",
    );
    const profiles = new VpsProfiles(db);
    const result = await profiles.handle({
      type: "check",
      host,
      login,
      project: 1,
    });
    assert.ok(result.check?.systemd);
    assert.equal(
      (db.prepare("SELECT data FROM vps").get()?.data as string).includes(
        login.password,
      ),
      false,
    );
    db.close();
    assert.equal(
      await executeSSH(
        host,
        { method: "file", key: client.private, passphrase: "test-passphrase" },
        "echo-test",
        "payload",
      ),
      "payload",
    );
    assert.ok(methods.includes("password") && methods.includes("publickey"));
  },
);

test("Лимит приватного ключа SSH проверяется в байтах до соединения", async () => {
  await assert.rejects(
    executeSSH(
      { host: "127.0.0.1", port: 1, user: "test", instance: "test", key: "" },
      { method: "file", key: "я".repeat(33000) },
      "check",
    ),
    /64 КБ/,
  );
});

import { Panels, relay } from "../desktop/panel";
import { openPanel } from "../server/panel";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";

test(
  "Панель VPS через SSH и локальный сокет · команды, файлы, изоляция и выход",
  { timeout: 20000 },
  async (t) => {
    const path =
      process.platform === "win32"
        ? "//./pipe/dbm-" + randomUUID()
        : join(tmpdir(), randomUUID() + ".sock");
    const calls: string[] = [];
    const id = "123456789012345678";
    const close = await openPanel(path, id, async (command) => {
      if (command.project !== 1) throw Error("project");
      calls.push(command.type);
      return {
        phase: "online",
        guilds: [],
        logs: [],
        result: "Сервер".repeat(5000),
        media: Uint8Array.of(0, 255),
      };
    });
    t.after(close);
    const keys = utils.generateKeyPairSync("ed25519");
    const server = new Server({ hostKeys: [keys.private] }, (client) => {
      client.on("error", () => {});
      client.on("authentication", (ctx) =>
        ctx.method === "password" && ctx.password === "test"
          ? ctx.accept()
          : ctx.reject(["password"]),
      );
      client.on("ready", () =>
        client.on("session", (accept) =>
          accept().on("exec", (start, _, info) => {
            const stream = start();
            if (!info.command.endsWith(" dbm-panel")) {
              stream.exit(1);
              stream.end();
              return;
            }
            const child = execFile(
              process.execPath,
              ["-e", relay(path), "dbm-panel"],
              { windowsHide: true, timeout: 5000 },
              (err, out) => {
                stream.write(out);
                stream.exit(err ? 1 : 0);
                stream.end();
              },
            );
            stream.pipe(child.stdin!);
          }),
        ),
      );
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    t.after(() => {
      server.close();
    });
    const host = {
      host: "127.0.0.1",
      user: "root",
      key: keys.public.trim(),
      port: (server.address() as import("node:net").AddressInfo).port,
      instance: "main",
    };
    const login = { method: "password" as const, password: "test" };
    const p = new Panels();
    let attempts = 0;
    const resume = () =>
      p.resume(9, async () => {
        attempts++;
        return { host, bot: id, login };
      });
    await Promise.all([resume(), resume()]);
    assert.equal(attempts, 1);
    const status = { type: "status" as const, project: 9 };
    const result = await p.execute(status);
    assert.equal(result.remoteConnected, true);
    assert.equal(result.result, "Сервер".repeat(5000));
    assert.deepEqual([...result.media!], [0, 255]);
    await p.execute({ type: "xp", project: 9, guild: "g", user: "1", xp: 50 });
    await assert.rejects(p.execute({ ...status, project: 10 }), /SSH/);
    await assert.rejects(p.execute({ type: "stop", project: 9 }), /недоступна/);
    const cancelled = new Panels();
    const pending = cancelled.resume(9, async () => ({ host, bot: id, login }));
    cancelled.close(9);
    await pending;
    assert.equal(cancelled.has(9), false);
    p.connect(9, host, "other", login);
    await assert.rejects(p.execute(status), /другой бот/);
    p.close(9);
    await resume();
    assert.equal(attempts, 1);
    await assert.rejects(p.execute(status), /SSH/);
    assert.deepEqual(calls, ["status", "xp"]);
  },
);

test("Автовход VPS не отменяет ручное отключение и не повторяет ошибку", async () => {
  const panels = new Panels();
  const attempt = panels.resume(1, async () => {
    throw Error("Ошибка SSH");
  });
  panels.close(1);
  await attempt;
  assert.equal(panels.has(1), false);
  let count = 0;
  for (let i = 0; i < 3; i++)
    await panels.resume(2, async () => {
      count++;
      throw Error("Вход отклонён");
    });
  assert.equal(count, 1);
  await assert.rejects(
    panels.execute({ type: "status", project: 2 }),
    /Вход отклонён/,
  );
});
