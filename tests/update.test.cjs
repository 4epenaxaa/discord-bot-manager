const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  crypto = require("node:crypto");
const { checkUpdate } = require("../dist/desktop/update");
test("Windows update verifies payload, version, publisher and rejects downgrades", async (t) => {
  const dir = fs.mkdtempSync(
    require("node:path").join(require("node:os").tmpdir(), "dbmu-"),
  );
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const exe = dir + "/setup.exe",
    sig = exe + ".sig",
    pair = crypto.generateKeyPairSync("ed25519"),
    key = pair.publicKey.export({ format: "pem", type: "spki" });
  fs.writeFileSync(exe, "test");
  const proof = crypto
    .sign(
      null,
      Buffer.from(
        "DBM-win-x64:0.30.10:" +
          crypto.createHash("sha256").update("test").digest("hex"),
      ),
      pair.privateKey,
    )
    .toString("base64");
  const write = (version) =>
    fs.writeFileSync(sig, JSON.stringify({ version, proof }));
  write("0.30.10");
  assert.equal(await checkUpdate(exe, sig, "0.30.9", key), "0.30.10");
  for (const current of ["0.30.10", "0.31.0"])
    assert.equal(await checkUpdate(exe, sig, current, key), null);
  await assert.rejects(checkUpdate(exe, sig, "0.30.9"));
  write("0.31.0");
  await assert.rejects(checkUpdate(exe, sig, "0.30.9", key));
  write("0.30.10");
  fs.appendFileSync(exe, "!");
  await assert.rejects(checkUpdate(exe, sig, "0.30.9", key));
});
