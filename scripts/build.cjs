const { buildSync } = require("esbuild");
const { copyFileSync, readdirSync, rmSync, existsSync } = require("node:fs");
const { join, basename } = require("node:path");
// tsc leaves emitted files behind when a source module is removed.
for (const folder of [
  "desktop",
  "shared",
  "ui",
  "ui/next",
  "tests",
  "server",
]) {
  const dir = join("dist", folder);
  if (!existsSync(dir)) continue;
  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".js")) continue;
    const source = join(folder, basename(file, ".js"));
    if (!existsSync(source + ".ts") && !existsSync(source + ".tsx"))
      rmSync(join(dir, file));
  }
}
const renderer = buildSync({
  metafile: true,
  entryPoints: ["ui/main.tsx"],
  loader: { ".png": "file" },
  bundle: true,
  minify: true,
  outdir: "dist/renderer",
});
const outputs = new Set(
  Object.keys(renderer.metafile.outputs).map((file) => basename(file)),
);
for (const file of readdirSync("dist/renderer")) {
  if (/-[A-Z0-9]{8}\.png$/.test(file) && !outputs.has(file))
    rmSync(join("dist/renderer", file));
}
copyFileSync("ui/index.html", "dist/renderer/index.html");
buildSync({
  entryPoints: ["desktop/core.ts"],
  bundle: true,
  platform: "node",
  outfile: "dist/desktop/core.js",
  external: [
    "@napi-rs/canvas",
    "cpu-features",
    "bufferutil",
    "utf-8-validate",
    "zlib-sync",
    "@discordjs/voice",
  ],
});

require("./server.cjs");
require("node:fs").mkdirSync("dist/server-bundle", { recursive: true });
for (const f of [
  "manager.cjs",
  "LICENSE",
  "THIRD_PARTY_NOTICES.md",
  "THIRD_PARTY_LICENSES.txt",
  "package.json",
  "package-lock.json",
  "control.cjs",
  "deploy.cjs",
])
  copyFileSync(
    "release/server-" + require("../package.json").version + "/" + f,
    "dist/server-bundle/" + f,
  );
