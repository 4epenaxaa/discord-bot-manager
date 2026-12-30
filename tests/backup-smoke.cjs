const { app, dialog } = require("electron");
const { mkdtempSync } = require("node:fs");
const { join } = require("node:path");
const assert = require("node:assert/strict");
app.setPath("userData", mkdtempSync(join(app.getPath("temp"), "dbm19-")));
function fail(reason) {
  console.error(reason);
  dialog.showErrorBox = (title, body) => console.error(title, body);
  clearTimeout(timer);
  app.exit(1);
}
const timer = setTimeout(() => fail("Backup timeout"), 30000);
dialog.showErrorBox = (title, body) => fail(title + " " + body);
app.on("browser-window-created", (_, win) => {
  win.show = win.focus = () => {};
  win.webContents.once("did-finish-load", async () => {
    const run = (code) => win.webContents.executeJavaScript(code);
    async function until(code) {
      for (let i = 0; i < 120; i++) {
        if (await run(code)) return;
        await new Promise((r) => setTimeout(r, 80));
      }
      throw Error(code + " " + (await run("document.body.innerText")));
    }
    try {
      const click = async (selector) => {
        const el = "document.querySelector(" + JSON.stringify(selector) + ")";
        await until(el + "?.offsetWidth>0 && !" + el + ".disabled");
        await run(el + ".click()");
      };
      await click(".firstRun .primary");
      await until("!!document.querySelector('dialog[open] input[name=name]')");
      await run(
        "const nameField=document.querySelector('dialog[open] input[name=name]');nameField.value='QA';nameField.form.requestSubmit()",
      );
      await until("!!document.querySelector('.guide29')");
      await run(
        "(" +
          require("./visit-section.cjs").toString() +
          ')("Резервные копии")',
      );
      await click(".backups [data-copy]");
      await run(
        "[...document.querySelectorAll('.backups button.primary')].find(x=>x.offsetWidth && x.textContent==='Создать').click()",
      );
      await until("!!document.querySelector('.backups details summary')");
      assert.equal(
        await run("document.querySelectorAll('.backupOverview strong').length"),
        3,
      );
      if (process.env.DBM_CAPTURE)
        require("node:fs").writeFileSync(
          "work/backups.png",
          (await win.webContents.capturePage()).toPNG(),
        );
      const s = await run("window.manager.backup({op:'list'})");
      assert.equal(s.items.length, 1);
      await click(".ask20[open] .actions button");
      await click(".copyLayout24 .quick24 button");
      await click(".backups details summary");
      await click(".backups [data-inspect='Восстановление']");
      await click(".backups [data-restore-preview]");
      await until(
        "document.querySelector('.backups').textContent.includes('Будет заменено')",
      );
      console.log("PASS backup center, creation and preview");
      if (process.env.DBM_TEST_ABORT === "1")
        throw Error("Expected test abort");
      clearTimeout(timer);
      app.quit();
    } catch (e) {
      fail(e);
    }
  });
});
require(
  process.env.DBM_PORTABLE_TEST
    ? "../release/" +
        require("../package.json").version +
        "/Discord Bot Manager/resources/app/dist/desktop/main.js"
    : "../dist/desktop/main.js",
);
