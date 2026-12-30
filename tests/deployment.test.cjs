const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const control = require("../server/control.cjs");
const { deploy } = require("../dist/desktop/deployment.js");
const { Store } = require("../dist/desktop/store.js");
const os = require("node:os");
const host = {
  host: "vps.example",
  user: "alice",
  port: 22,
  instance: "main",
  key:
    "ssh-ed25519 " +
    Buffer.concat([
      Buffer.from("0000000b7373682d6564323535313900000020", "hex"),
      Buffer.alloc(32, 42),
    ]).toString("base64"),
};
const bot = "123456789012345678";

function ubuntu() {
  const files = new Map([
    ["/etc/passwd", ""],
    ["/etc/group", ""],
    ["/usr/bin/npm", ""],
    ["/run/systemd/system", ""],
  ]);
  const commands = [];
  let current = 0,
    active = false,
    healthy = true;
  const read = (p) => {
    if (typeof p === "number") p = "/var/lib/dbm-main/project.sqlite";
    p = p.replace(
      "/opt/dbm-main/current/",
      files.get("/opt/dbm-main/current") + "/",
    );
    if (!files.has(p)) throw Error("missing " + p);
    return files.get(p);
  };
  const mock = {
    constants: fs.constants,
    openSync: () => 3,
    fstatSync: () => ({ isFile: () => true }),
    closeSync() {},
    existsSync: (p) => files.has(p),
    writeFileSync: (p, v) => files.set(p, v),
    readFileSync: read,
    chownSync() {},
    chmodSync() {},
    mkdirSync: (p) => files.set(p, true),
    mkdtempSync: (p) => p + ++current,
    lstatSync: (p) => ({
      uid: 0,
      isDirectory: () => files.get(p) === true,
      isFile: () => files.has(p) && files.get(p) !== true,
    }),
    unlinkSync: (p) => {
      if (!files.delete(p)) throw Error("missing " + p);
    },
    renameSync: (a, b) => {
      for (const [k, v] of [...files])
        if (k.startsWith(a + "/")) {
          files.set(b + k.slice(a.length), v);
          files.delete(k);
        }
      files.set(b, read(a));
      files.delete(a);
    },
    symlinkSync: (to, p) => files.set(p, to),
    readlinkSync: read,
    rmSync: (p) => files.delete(p),
  };
  function exec(bin, args, opts) {
    if (bin === "/usr/sbin/runuser") {
      const t = JSON.parse(opts.input).transfer;
      return JSON.stringify({
        hash: "a".repeat(64),
        data: t.direction === "pull" ? "demo" : undefined,
        conflict: t.base === "conflict",
      });
    }
    commands.push([bin, ...args]);
    if (bin === "/usr/bin/id") return "1001";
    if (bin === "/usr/bin/systemctl") {
      if (args[0] === "show") return "not-found";
      if (args[0] === "start") active = true;
      if (args[0] === "stop") active = false;
    }
    return "";
  }
  const context = {
    Buffer,
    module: { exports: {} },
    process: { getuid: () => 0, argv: [] },
    require: (id) => {
      switch (id) {
        case "node:fs":
          return mock;
        case "node:path":
          return path.posix;
        case "node:crypto":
          return require(id);
        case "node:child_process":
          return { execFileSync: exec };
        case "node:timers/promises":
          return { setTimeout: async () => {} };
        case "/opt/dbm-main/control.cjs":
          return {
            service: (_, action) => {
              if (action !== "status") exec("/usr/bin/systemctl", [action]);
              return {
                state: active ? "active" : "inactive",
                discord: active && healthy,
              };
            },
          };
        default:
          throw Error(id);
      }
    },
  };
  vm.runInNewContext(fs.readFileSync("server/deploy.cjs", "utf8"), context);
  const request = (action, extra = {}) =>
    context.module.exports.deploy({
      name: "main",
      action,
      bot,
      token: "z".repeat(55),
      database: Buffer.from("snapshot").toString("base64"),
      files: {
        "package.json": JSON.stringify({ version: current + 1 }),
        "package-lock.json": "{}",
        "manager.cjs": "test",
        LICENSE: "GPL-3.0-only",
        "THIRD_PARTY_LICENSES.txt": "notices",
        "THIRD_PARTY_NOTICES.md": "sources",
        "control.cjs": "test",
      },
      ...extra,
    });
  return {
    files,
    commands,
    request,
    fail: () => {
      healthy = false;
    },
  };
}

test("Установка включает автозапуск, повторная установка не затирает проект", async () => {
  const { files, commands, request } = ubuntu();
  assert.equal((await request("install")).discord, true);
  for (const [file, text] of Object.entries({
    LICENSE: "GPL-3.0-only",
    "THIRD_PARTY_LICENSES.txt": "notices",
    "THIRD_PARTY_NOTICES.md": "sources",
  })) {
    assert.equal(files.get("/opt/dbm-main/release-1/" + file).toString(), text);
  }
  assert.ok(
    commands.some((c) => c[1] === "enable" && c[2] === "dbm@main.service"),
  );
  assert.match(
    files.get("/etc/systemd/system/dbm@main.service"),
    /LoadCredential=discord-token:/,
  );
  assert.equal(
    files.get("/var/lib/dbm-main/project.sqlite").toString(),
    "snapshot",
  );
  await assert.rejects(request("install"), /exists/);
  assert.equal((await request("stop")).state, "inactive");
  assert.equal((await request("start")).state, "active");
});
test("Обновление и откат сохраняют данные и отдельную резервную копию", async () => {
  const { files, request } = ubuntu();
  await request("install");
  assert.equal((await request("update")).version, 2);
  assert.equal(
    files.get("/opt/dbm-main/before-switch.sqlite").toString(),
    "snapshot",
  );
  assert.equal((await request("rollback")).version, 1);
  assert.equal(
    files.get("/var/lib/dbm-main/project.sqlite").toString(),
    "snapshot",
  );
});
test("При потере связи с Discord переключение отменяется", async () => {
  const { files, request, fail } = ubuntu();
  await request("install");
  const old = files.get("/opt/dbm-main/current");
  fail();
  await assert.rejects(request("update"), /restored/);
  assert.equal(files.get("/opt/dbm-main/current"), old);
});
test("Доступ выдаётся по UID и проверяется заново после отзыва", async (t) => {
  const { files, request } = ubuntu();
  await request("install");
  await request("access", { user: "bob", role: "operator" });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dbm-acl-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sync = () =>
    fs.writeFileSync(
      path.join(dir, "access.json"),
      files.get("/opt/dbm-main/access.json"),
    );
  sync();
  assert.equal(control.authorize(dir, "1001", "restart"), "operator");
  assert.throws(() => control.authorize(dir, "1001", "stop"));
  assert.throws(() => control.authorize(dir, "1002", "status"));
  assert.equal(control.allowed("admin", "install"), false);
  assert.equal(control.allowed("observer", "restart"), false);
  assert.equal(control.allowed("admin", "stop"), true);
  await request("access", { user: "bob", role: "revoke" });
  sync();
  assert.throws(() => control.authorize(dir, "1001", "restart"));
});
test("Только установка читает секрет, он не передаётся через аргументы SSH", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dbm-transfer-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "manager.sqlite");
  const db = new Store(file);
  db.execute({ type: "create", name: "test" });
  db.credentials.save(
    1,
    { id: bot, name: "Test", avatar: null },
    "local-vault",
  );
  db.close();
  const token = "test-token".repeat(6);
  let opened = 0;
  const task = async (action, delegated = false) =>
    deploy(
      { type: "operate", host, action, delegated },
      1,
      file,
      async () => {
        opened++;
        return token;
      },
      async (_, command, payload) => {
        assert.ok(!command.includes(token));
        assert.ok(command.length < 31000);
        const input = JSON.parse(payload);
        if (action === "install") {
          assert.equal(input.token, token);
          assert.equal(input.bot, bot);
          assert.equal(
            Buffer.from(input.database, "base64").includes("local-vault"),
            false,
          );
        } else assert.ok(!payload.includes(token));
        return JSON.stringify({
          state: "active",
          discord: true,
          role: delegated ? "operator" : "owner",
        });
      },
    );
  await task("install");
  await task("update");
  await task("restart", true);
  await assert.rejects(task("install", true), /владельцу/);
  assert.equal(opened, 1);
});

const { prepare, asOwner } = require("../dist/desktop/runtime.js");
test("Автоподготовка сверяет хеш до распаковки и не передаёт пароль аргументом", async () => {
  const login = { method: "password", password: "test pass $xx" };
  const result = await prepare(host, login, async (_, command, input) => {
    assert.ok(!command.includes(login.password));
    assert.ok(
      command.includes("sha256sum") &&
        command.indexOf("sha256sum") < command.indexOf("tar --no-same-owner"),
    );
    assert.ok(command.includes("aarch64") && command.includes("x86_64"));
    assert.ok(input.startsWith(login.password + "\n"));
    return "ready\n";
  });
  assert.equal(result, "ready");
  assert.deepEqual(asOwner({ ...host, user: "root" }, login, "cmd", "data"), {
    command: "cmd",
    input: "data",
  });
});
test("При ошибках проверки VPS подготовка завершается до передачи проекта", async () => {
  for (const error of [
    "occupied",
    "checksum",
    "unsupported",
    "download",
    "systemd",
  ]) {
    await assert.rejects(prepare(host, undefined, async () => error));
  }
  assert.equal(
    await prepare(host, undefined, async () => "installed"),
    "installed",
  );
});

test("После остановки запуск ждёт Discord и не включает автозапуск при сбое", async () => {
  const { request, commands, fail } = ubuntu();
  await request("install");
  await request("stop");
  commands.length = 0;
  fail();
  await assert.rejects(request("start"), /health/);
  assert.equal(
    commands.some((c) => c[1] === "enable"),
    false,
  );
  assert.equal((await request("status")).state, "inactive");
});
test("Диагностика выдаёт только известные коды без строк журнала", () => {
  const { classify } = require("../server/deploy.cjs");
  assert.equal(classify("DBM_FAILURE token\nОперация не выполнена."), "token");
  assert.equal(classify("status=203/EXEC"), "executable");
  assert.equal(classify("Операция не выполнена."), "legacy");
  assert.equal(classify("DBM_FAILURE secret-data"), "health");
  assert.equal(classify("Cannot find module 'x'"), "module");
});

test("Удаление только подтверждённого экземпляра, архив и повторная установка", async () => {
  const { request, files, commands } = ubuntu();
  await request("install");
  files.set(
    "/etc/passwd",
    "dbm-main:x:992:993::/home/dbm-main:/usr/sbin/nologin",
  );
  files.set("/opt/dbm-other/token", "untouched");
  const task = { expectedBot: bot, confirmation: "main" };
  const n = commands.length;
  await assert.rejects(
    request("uninstall", { ...task, confirmation: "other" }),
    /changed/,
  );
  await assert.rejects(
    request("uninstall", { ...task, expectedBot: "123456789012345679" }),
    /changed/,
  );
  files.set("/opt/dbm-main/access.json", '[{"uid":1001}]');
  await assert.rejects(request("uninstall", task), /grants/);
  assert.equal(commands.length, n);
  files.set("/opt/dbm-main/access.json", "[]");
  const result = await request("uninstall", task);
  assert.equal(result.state, "removed");
  assert.equal(
    files.get(result.archive + "/project.sqlite").toString(),
    "snapshot",
  );
  assert.equal(files.get("/opt/dbm-other/token"), "untouched");
  assert.ok(
    ![...files.keys()].some(
      (k) => k.endsWith("/token") && !k.includes("other"),
    ),
  );
  assert.ok(!files.has("/etc/systemd/system/dbm@main.service"));
  assert.ok(!files.has("/opt/dbm-main"));
  assert.ok(!files.has("/var/lib/dbm-main"));
  const next = "123456789012345679";
  await request("install", { bot: next });
  assert.equal(files.get("/opt/dbm-main/bot-id"), next);
  assert.equal(commands.filter((c) => c[0] === "/usr/sbin/useradd").length, 1);
  assert.equal(
    files.get(result.archive + "/project.sqlite").toString(),
    "snapshot",
  );
});
test("Удаление недоступно участнику и требует точного имени перед SSH", async () => {
  for (const delegated of [true, false]) {
    let sent = false;
    await assert.rejects(
      deploy(
        {
          host,
          delegated,
          action: "uninstall",
          expectedBot: bot,
          confirmation: delegated ? "main" : "wrong",
        },
        1,
        "",
        async () => "",
        async () => {
          sent = true;
          return "";
        },
      ),
    );
    assert.equal(sent, false);
  }
});

test("Передача только после остановки, при конфликте запуск отменяется", async () => {
  const { request } = ubuntu();
  await request("install");
  await assert.rejects(
    request("stop", { transfer: { bot: "other", direction: "pull" } }),
    /changed/,
  );
  assert.equal((await request("status")).state, "active");
  const stopped = await request("stop", {
    transfer: { bot, direction: "pull" },
  });
  assert.equal(stopped.state, "inactive");
  assert.equal(stopped.receipt.data, "demo");
  const conflict = await request("start", {
    transfer: { bot, direction: "push", base: "conflict" },
  });
  assert.ok(conflict.receipt.conflict);
  assert.equal((await request("status")).state, "inactive");
  assert.equal(
    (
      await request("start", {
        transfer: { bot, direction: "push", source: "a".repeat(64) },
      })
    ).state,
    "active",
  );
});

test("Старая служба продолжает работать до обновления", async () => {
  const { request, files } = ubuntu();
  await request("install");
  files.set(
    files.get("/opt/dbm-main/current") + "/package.json",
    JSON.stringify({ version: "0.28.2" }),
  );
  await assert.rejects(
    request("stop", { transfer: { bot, direction: "pull" } }),
    /sync/,
  );
  assert.equal((await request("status")).state, "active");
});

test("Обновление VPS не понижает версию действующей службы", async () => {
  const { request, files } = ubuntu();
  await request("install");
  const path = files.get("/opt/dbm-main/current") + "/package.json";
  files.set(path, JSON.stringify({ version: "0.30.10" }));
  await assert.rejects(
    request("update", {
      files: { "package.json": JSON.stringify({ version: "0.30.9" }) },
    }),
    /newer/,
  );
  assert.equal((await request("status")).version, "0.30.10");
  assert.equal((await request("status")).state, "active");
});
