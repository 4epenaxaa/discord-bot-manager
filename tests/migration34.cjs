const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const root = fs.mkdtempSync(
  path.join(require("node:os").tmpdir(), "DBM переход "),
);
const prior = "0.33.0",
  current = require("../package.json").version;
const build = (v) =>
  path.resolve(
    __dirname,
    "../release",
    v,
    "Discord Bot Manager/resources/app/dist/desktop",
  );
const file = path.join(root, "manager.sqlite");
async function run() {
  const exe = path.resolve(
    __dirname,
    "../release",
    current,
    "DBM-Setup-" + current + ".exe",
  );
  assert.equal(
    await require(path.join(build(prior), "update")).checkUpdate(
      exe,
      exe + ".sig",
      prior,
    ),
    current,
  );
  let state;
  for (const v of [prior, current, current]) {
    const { Store } = require(path.join(build(v), "store"));
    const db = new Store(file);
    try {
      if (v === prior) {
        db.execute({ type: "create", name: "Тестовый проект" });
        db.execute({ type: "create", name: "Второй" });
        db.execute({ type: "appearance", theme: "light", accent: "#49cdac" });
        db.credentials.save(
          1,
          { id: "123456789012345678", name: "Fixture", avatar: null },
          "fixture",
        );
        db.vps.reserve(1);
        state = db.execute({ type: "read" });
      }
      assert.deepEqual(db.execute({ type: "read" }), state);
      assert.equal(db.credentials.secret(1), "fixture");
      assert.ok(db.vps.reserved(1));
      assert.equal(
        db.database.prepare("pragma integrity_check").get().integrity_check,
        "ok",
      );
    } finally {
      db.close();
    }
  }
  console.log(
    "PASS previous signature, SQLite migration, second start, profile, credentials, VPS lock",
  );
}
run().finally(() => fs.rmSync(root, { recursive: true, force: true }));
