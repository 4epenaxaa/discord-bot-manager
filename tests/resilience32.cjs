const { app, dialog, utilityProcess } = require("electron");
const { join } = require("node:path");
const fs = require("node:fs"),
  assert = require("node:assert/strict");
const { setTimeout: pause } = require("node:timers/promises");
const root = fs.mkdtempSync(join(app.getPath("temp"), "dbm-fault-"));
app.setPath("userData", root);
const children = [],
  fork = utilityProcess.fork;
utilityProcess.fork = (...args) => {
  const child = fork(...args);
  children.push(child);
  return child;
};
const fail = (error) => {
  console.error(error);
  dialog.showErrorBox = () => {};
  app.exit(1);
};
dialog.showErrorBox = (title, body) => fail(Error(title + " " + body));
dialog.showMessageBox = async () => {
  throw Error("unexpected native dialog");
};
const guard = setTimeout(() => fail(Error("timeout")), 60000);
app.once("browser-window-created", (_, win) => {
  win.show = win.focus = () => {};
  win.webContents.once("did-finish-load", async () => {
    try {
      const run = (s) => win.webContents.executeJavaScript(s);
      async function until(fn) {
        for (let i = 0; i < 180; i++) {
          if (await fn()) return;
          await pause(75);
        }
        throw Error(String(fn));
      }
      await until(() => run("!!document.querySelector('.firstRun .primary')"));
      await run("document.querySelector('.firstRun .primary').click()");
      await until(() =>
        run("!!document.querySelector('dialog[open] input[name=name]')"),
      );
      await run(
        "var field=document.querySelector('dialog[open] input[name=name]');field.value='Recovery';field.form.requestSubmit()",
      );
      await until(() =>
        run("!!document.querySelector('.guide29 input[type=password]')"),
      );
      await run(
        "window.marker=document.querySelector('.guide29 input[type=password]');window.marker.value='local-only';window.restored=0;window.addEventListener('dbm-panel',()=>window.restored++)",
      );
      const read = () => run("window.manager.execute({type:'read'})");
      const before = await read();
      assert.equal(before.projects.length, 1);
      const id = before.selected;
      const db = new (require("node:sqlite").DatabaseSync)(
        join(root, "manager.sqlite"),
      );
      db.prepare("INSERT INTO vps_running VALUES(?)").run(id);
      db.close();
      for (let i = 1; i <= 4; i++) {
        assert.equal(children.length, i);
        assert.ok(children.at(-1).kill());
        if (i === 4) {
          await until(() =>
            run("!!document.querySelector('.coreRecovery button')"),
          );
          await pause(650);
          assert.equal(children.length, 4);
          await run("document.querySelector('.coreRecovery button').click()");
        }
        await until(() => run("window.restored>=" + i));
        assert.equal(children.length, i + 1);
        assert.deepEqual(await read(), before);
        assert.equal(
          await run("window.marker.isConnected && window.marker.value"),
          "local-only",
        );
        assert.equal((await run("window.manager.fleet()"))[id], "vps");
        await assert.rejects(
          run("window.manager.bot.command({type:'start',project:" + id + "})"),
          /VPS/,
        );
        console.log("PASS crash", i, "project, draft and VPS lock");
      }
      assert.equal(win.isVisible(), false);
      clearTimeout(guard);
      app.quit();
    } catch (e) {
      fail(e);
    }
  });
});
const base = process.env.DBM_PACKAGED_TEST
  ? join(
      __dirname,
      "..",
      "release",
      require("../package.json").version,
      "Discord Bot Manager",
      "resources/app",
    )
  : join(__dirname, "..");
require(join(base, "dist/desktop/main.js"));
