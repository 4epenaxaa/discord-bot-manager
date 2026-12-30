const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  crypto = require("node:crypto");
const {
  Releases,
  policy,
  normalize,
  eligible,
} = require("../dist/desktop/github");
function fixture(t, modify = (url, res) => res) {
  const root = fs.mkdtempSync(
    require("node:path").join(require("node:os").tmpdir(), "gh33-"),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  const exe = "installer";
  const name = "DBM-Setup-0.33.0.exe";
  const sig = JSON.stringify({
    version: "0.33.0",
    proof: crypto
      .sign(
        null,
        Buffer.from(
          "DBM-win-x64:0.33.0:" +
            crypto.createHash("sha256").update(exe).digest("hex"),
        ),
        privateKey,
      )
      .toString("base64"),
  });
  const meta = {
    tag_name: "v0.33.0",
    draft: false,
    prerelease: false,
    assets: [
      { name, size: exe.length },
      { name: name + ".sig", size: sig.length },
    ],
  };
  const get = async (u) =>
    modify(
      u.href,
      new Response(
        u.host === "api.github.com"
          ? JSON.stringify(meta)
          : u.href.endsWith(".sig")
            ? sig
            : exe,
      ),
      meta,
    );
  return {
    r: new Releases(
      root,
      "0.32.0",
      { repo: "https://github.com/example/dbm", download: true },
      get,
      publicKey,
    ),
    root,
  };
}
test("GitHub source, settings and version ordering", async (t) => {
  const { r, root } = fixture(t);
  assert.equal((await policy(root)).repo, "4epenaxaa/discord-bot-manager");
  assert.equal(r.state.policy.repo, "example/dbm");
  for (const repo of [
    "http://github.com/a/b",
    "../a",
    "a/b?token",
    "a/..",
    "a/b/c",
  ])
    assert.throws(() => normalize({ repo }));
  assert.equal(eligible("0.9.9", "0.33.0"), true);
  for (const v of ["0.33.0", "0.34.0", undefined, "dev"])
    assert.equal(eligible(v, "0.33.0"), false);
  await r.run("save", { ...r.state.policy, download: false });
  assert.deepEqual(await policy(root), r.state.policy);
  assert.equal((await r.run("check")).ready, "");
  assert.equal((await r.run("download")).ready, "0.33.0");
  assert.equal(fs.readFileSync(r.file, "utf8"), "installer");
  await r.run("save", { repo: "" });
  assert.equal(r.state.ready, "");
  assert.equal(r.file, "");
});
test("automatic signed download follows GitHub asset redirect", async (t) => {
  const { r } = fixture(t, (url, res) =>
    url.startsWith("https://github.com/") && url.endsWith(".exe")
      ? Response.redirect("https://release-assets.githubusercontent.com/file")
      : res,
  );
  assert.equal((await r.run("check")).ready, "0.33.0");
});
for (const [name, change] of Object.entries({
  tamper: () => new Response("installer".toUpperCase()),
  oversize: () => new Response("installer!"),
  truncated: () => new Response("in"),
  redirect: () => Response.redirect("https://example.org/"),
  http: () => new Response(null, { status: 404 }),
})) {
  test("reject " + name, async (t) => {
    const { r, root } = fixture(t, (url, res) =>
      url.endsWith(".exe") ? change() : res,
    );
    await r.run("check");
    assert.equal(r.file, "");
    assert.deepEqual(fs.readdirSync(root), []);
  });
}
test("cancel and prevent concurrent downloads", async (t) => {
  let release;
  const { r } = fixture(
    t,
    (url, res) =>
      new Promise((resolve) => {
        release = () => resolve(res);
      }),
  );
  const active = r.run("check");
  assert.equal((await r.run("download")).busy, true);
  await r.run("cancel");
  release();
  await active;
  assert.equal(r.state.busy, false);
  assert.equal(r.file, "");
});

test("removed GitHub release clears pending exit installer", async (t) => {
  let removed = false;
  const { r } = fixture(t, (_, res) =>
    removed ? new Response(null, { status: 404 }) : res,
  );
  await r.run("check");
  const old = r.file;
  assert.ok(fs.existsSync(old));
  removed = true;
  await r.run("check");
  assert.equal(r.state.ready, "");
  assert.equal(r.state.latest, "");
  assert.equal(r.file, "");
  assert.equal(fs.existsSync(old), false);
});
