const original = global.fetch;
global.fetch = async (url) => {
  assert.equal(
    String(url),
    "https://api.github.com/repos/example/dbm/releases/latest",
  );
  return new Response(
    JSON.stringify({
      tag_name: "v999.0.0",
      draft: false,
      prerelease: false,
    }),
  );
};
const { app, dialog } = require("electron");
const { mkdtempSync } = require("node:fs");
const { join } = require("node:path");
const assert = require("node:assert/strict");
const { groups } = require("../dist/shared/backup");
const dir = mkdtempSync(join(app.getPath("temp"), "dbm-qa26-"));
app.setPath("userData", dir);
const fail = (e) => {
  console.error(e);
  dialog.showErrorBox = (title, body) => console.error(title, body);
  app.exit(1);
};
dialog.showErrorBox = (title, message) =>
  fail(new Error(title + " " + message));
const loginChanges = [];
app.setLoginItemSettings = (options) => loginChanges.push(options);
const watchdog = setTimeout(() => fail(new Error("IPC timeout")), 45000);
app.once("browser-window-created", (_, win) => {
  win.show = win.focus = () => {};
  win.webContents.once("did-finish-load", async () => {
    try {
      const call = (method, ...args) =>
        win.webContents.executeJavaScript(
          "window.manager." + method + "(..." + JSON.stringify(args) + ")",
        );
      const project = (type, other = {}) => call("execute", { type, ...other });
      const backup = (op, other = {}) => call("backup", { op, ...other });
      await new Promise((r) => setTimeout(r, 500));
      assert.equal((await project("read")).projects.length, 0);
      await win.webContents.executeJavaScript(`(async()=>{
        const wait=async selector=>{
          for(let n=0;n<100;n++){const el=document.querySelector(selector);if(el?.offsetWidth)return el;await new Promise(r=>setTimeout(r,40));}
          throw Error("First run: "+selector);
        };
        (await wait(".firstRun .primary")).click();
        const name=await wait("dialog[open] input[name=name]");
        name.value="Первый";
        name.form.requestSubmit();
        const token=await wait(".guide29 input[type=password]");
        if(token.value||token.autocomplete!=="off"||!document.querySelector(".tokenSetup .open24"))throw Error("Token step");
        document.querySelector(".tokenSetup .open24").click();
        const close=await wait(".tokenSetup dialog[open] header button");
        close.click();
      })()`);
      const first = (await project("read")).selected;
      assert.ok(first);
      console.log("PASS clean first run, project creation, token help");
      const prefs = await call("desktop", "get");
      for (const login of [true, true, false])
        await call("desktop", "save", { ...prefs, login });
      if (process.platform === "win32") {
        assert.deepEqual(
          loginChanges.map((x) => x.openAtLogin),
          [true, true, false],
        );
        assert.equal(loginChanges[1].path, process.execPath);
      }
      console.log("PASS startup path refreshed on migration (mock Windows)");
      const fs = require("node:fs");
      const initial = (await call("bot.github", "state")).policy;
      assert.equal(initial.repo, "");
      assert.equal(initial.vps, false);
      assert.equal(initial.exit, false);
      const saved = await call("bot.github", "save", {
        ...initial,
        auto: false,
        download: false,
        repo: "https://github.com/example/dbm",
      });
      assert.equal(saved.policy.repo, "example/dbm");
      try {
        const check = await call("bot.github", "check");
        assert.equal(check.latest, "999.0.0");
        assert.equal(check.ready, "");
      } finally {
        global.fetch = original;
      }
      assert.equal((await call("bot.github", "save", initial)).latest, "");
      console.log("PASS GitHub update IPC, manual mode and source reset");
      const fake = join(dir, "invalid.exe");
      fs.writeFileSync(fake, "invalid");
      dialog.showOpenDialog = async () => ({ filePaths: [] });
      assert.equal(await call("bot.installUpdate"), "");
      dialog.showOpenDialog = async () => ({ filePaths: [fake] });
      assert.match(await call("bot.installUpdate"), /подпись/);
      fs.writeFileSync(
        fake + ".sig",
        JSON.stringify({ version: "99.1.1", proof: "!" }),
      );
      assert.match(await call("bot.installUpdate"), /подпись/);
      assert.ok(!fs.readdirSync(dir).some((x) => x.startsWith("dbm-update-")));
      console.log(
        "PASS update IPC cancel, missing signature, wrong signature, cleanup",
      );
      const second = (await project("create", { name: "Второй" })).selected;
      await assert.rejects(
        project("create", { name: " Первый " }),
        /название уже занято/,
      );
      await project("select", { id: first });
      await project("appearance", { theme: "light", accent: "#49cdac" });
      assert.equal((await call("fleet"))[second], "offline");
      assert.equal(
        (await call("bot.command", { type: "status", project: first })).phase,
        "offline",
      );
      await assert.rejects(
        call("bot.command", { type: "start", project: first }),
        /подключите бота/,
      );
      console.log("PASS projects, offline status, rejected empty credentials");
      const port = Number(process.env.DBM_TEST_PORT);
      assert.ok(port > 0);
      const vps = (type, data = {}) =>
        call("bot.vps", { project: first, type, ...data });
      const host = {
        host: "127.0.0.1",
        user: "test",
        port,
        key: "",
        instance: "main",
      };
      host.key = (await vps("identify", { host })).identity.key;
      assert.ok(
        (
          await vps("check", {
            host,
            remember: true,
            login: { method: "password", password: "local-test-only" },
          })
        ).check.systemd,
      );
      assert.deepEqual((await vps("read")).host, host);
      assert.equal(
        (await call("bot.vps", { type: "read", project: second })).host,
        undefined,
      );
      assert.equal((await vps("read")).hasPassword, true);
      assert.ok((await vps("check", { host, useSaved: true })).check.systemd);
      await assert.rejects(
        vps("check", { host: { ...host, user: "other" }, useSaved: true }),
      );
      {
        const { VpsProfiles } = require(
          join(base, "dist", "desktop", "vps.js"),
        );
        const db = new (require("node:sqlite").DatabaseSync)(
          join(dir, "manager.sqlite"),
        );
        try {
          const reopened = new VpsProfiles(db);
          const secret = db
            .prepare("SELECT secret FROM vps_password WHERE project=?")
            .get(first).secret;
          assert.ok(!secret.includes("local-test-only"));
          const checked = await reopened.handle(
            { type: "check", host, project: first, useSaved: true },
            undefined,
            async (op, value) => {
              assert.equal(op, "open");
              return require("electron").safeStorage.decryptString(
                Buffer.from(value, "base64"),
              );
            },
          );
          assert.ok(checked.check.systemd);
          db.prepare("INSERT INTO bots VALUES(?,?,?,NULL,?)").run(
            first,
            "123456789012345678",
            "Fixture",
            "unused",
          );
          await call("bot.github", "save", { ...initial, vps: true });
          reopened.reserve(first);
          await project("read");
          const status = () =>
            call("bot.command", { type: "status", project: first });
          const connected = await status();
          assert.equal(connected.remoteConnected, true, connected.remoteError);
          assert.equal(connected.phase, "online");
          const sessionStatus = () =>
            vps("operate", {
              host,
              action: "status",
              delegated: false,
              useSession: true,
            });
          assert.equal(
            (await sessionStatus()).remote.version,
            require("../package.json").version,
          );
          console.log("PASS automatic VPS update on local SSH");
          const guild = "111111111111111111";
          const commands = [
            { type: "status", selectedGuild: guild },
            {
              type: "ranking",
              guild,
              ranking: require("../dist/shared/ranking").initialRank,
            },
            { type: "moderation", guild, policy: { enabled: false } },
            ...["people", "access", "studio"].map((type) => ({
              type,
              guild,
              task: { op: "list" },
            })),
            { type: "stats", guild, task: { op: "read", period: { days: 7 } } },
            { type: "journal", guild, task: { op: "list", filter: {} } },
            { type: "directory", guild, kind: "Участники", query: "" },
            { type: "memberInfo", guild, user: "222222222222222222" },
            {
              type: "music",
              guild,
              music: { action: "search", query: "fixture" },
            },
          ];
          async function checkSections() {
            await Promise.all(
              commands.map(async (command) => {
                const reply = await call("bot.command", {
                  ...command,
                  project: first,
                });
                assert.equal(reply.remoteConnected, true, reply.remoteError);
                assert.equal(reply.result, command.type);
              }),
            );
          }
          await Promise.all([checkSections(), sessionStatus()]);
          console.log("PASS concurrent sections then VPS status");
          await Promise.all([sessionStatus(), checkSections()]);
          console.log("PASS VPS status then concurrent sections");
          await vps("disconnect");
          await assert.rejects(sessionStatus());
          assert.equal((await status()).remoteConnected, false);
          reopened.release(first);
          db.prepare("DELETE FROM bots WHERE project=?").run(first);
          console.log("PASS automatic VPS connection and manual disconnect");
        } finally {
          db.close();
        }
      }
      await vps("forgetPassword");
      assert.equal((await vps("read")).hasPassword, false);
      await assert.rejects(vps("check", { host, useSaved: true }));
      await vps("forget");
      console.log("PASS SSH on loopback");
      assert.equal(await call("audioCheck"), 100);
      console.log("PASS audio decode and Opus");
      const password = "fixture-password";
      const before = await project("read");
      const page = await backup("create", {
        project: 0,
        groups,
        password,
        tokens: false,
        title: "QA",
      });
      const id = page.items[0].id;
      const options = {
        groups,
        mode: "replace",
        project: 0,
        conflict: "take",
        name: "",
      };
      await project("delete", { id: second });
      await project("appearance", { theme: "dark", accent: "#5865f2" });
      await assert.rejects(
        backup("preview", { id, password: "incorrect", options }),
        /Неверный пароль/,
      );
      const p = await backup("preview", { id, password, options });
      assert.ok(p.preview.ticket);
      await backup("restore", {
        id,
        password,
        options,
        ticket: p.preview.ticket,
      });
      assert.deepEqual(await project("read"), before);
      assert.ok((await backup("list")).items.some((i) => i.kind === "safety"));
      await backup("checkDb");
      console.log("PASS encrypted backup, preview, restore, safety, database");
      assert.equal(
        await win.webContents.executeJavaScript("typeof window.require"),
        "undefined",
      );
      // Only a random fixture in the isolated userData directory.
      const { safeStorage } = require("electron");
      const { DatabaseSync } = require("node:sqlite");
      const { decode, encode, read } = require(
        join(base, "dist", "desktop", "backupCodec.js"),
      );
      const sample = require("node:crypto").randomUUID();
      const archive = decode(read(page.items[0].file), password);
      archive.rows.bots.push({
        project: first,
        id: "123",
        name: "QA",
        avatar: null,
      });
      archive.tokens = { 123: sample };
      const source = join(dir, "transfer.dbmbak");
      require("node:fs").writeFileSync(source, encode(archive, password), {
        flag: "wx",
      });
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [source],
      });
      const imported = (await backup("import")).items[0].id;
      const task = { id: imported, password, options };
      const preview = await backup("preview", task);
      assert.ok(!JSON.stringify(preview).includes(sample));
      await backup("restore", { ...task, ticket: preview.preview.ticket });
      const sql = new DatabaseSync(join(dir, "manager.sqlite"), {
        readOnly: true,
      });
      try {
        const saved = sql
          .prepare("SELECT secret FROM bots WHERE id='123'")
          .get().secret;
        assert.ok(!saved.includes(sample));
        assert.ok(
          safeStorage.decryptString(Buffer.from(saved, "base64")) === sample,
        );
        assert.ok(!JSON.stringify(await project("read")).includes(saved));
        const plain = await backup("create", {
          project: 0,
          groups,
          password: "",
          tokens: false,
          title: "local",
        });
        const clean = JSON.stringify(decode(read(plain.items[0].file)));
        assert.ok(!clean.includes(sample) && !clean.includes(saved));
        const transfer = await backup("create", {
          project: 0,
          groups,
          password,
          tokens: true,
          title: "transfer",
        });
        assert.ok(
          decode(read(transfer.items[0].file), password).tokens["123"] ===
            sample,
        );
      } finally {
        sql.close();
      }
      console.log(
        "PASS OS vault, IPC, token transfer and secret-free default backup",
      );
      assert.equal(win.isVisible(), false);
      clearTimeout(watchdog);
      app.quit();
    } catch (e) {
      fail(e);
    }
  });
});
const base = process.env.DBM_PORTABLE_TEST
  ? join(
      __dirname,
      "..",
      "release",
      require("../package.json").version,
      "Discord Bot Manager",
      "resources",
      "app",
    )
  : join(__dirname, "..");
require(join(base, "dist", "desktop", "main.js"));
