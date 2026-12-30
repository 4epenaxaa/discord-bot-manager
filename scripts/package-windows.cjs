const {
  mkdirSync,
  copyFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} = require("node:fs");
const { join, dirname } = require("node:path");
function copyTree(source, target) {
  mkdirSync(target, { recursive: true });
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const from = join(source, entry.name);
    const to = join(
      target,
      entry.name === "electron.exe" ? "Discord Bot Manager.exe" : entry.name,
    );
    if (entry.isDirectory()) copyTree(from, to);
    else if (entry.isFile()) copyFileSync(from, to);
  }
}
const out = join(
  "release",
  require("../package.json").version,
  "Discord Bot Manager",
);
const dest = join(out, "resources/app");
function pruneGenerated(folder, pattern, current) {
  const dir = join(dest, "dist", folder);
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && pattern.test(entry.name) && !current.has(entry.name))
      unlinkSync(join(dir, entry.name));
  }
}
copyTree(dirname(require("electron")), out);
for (const dir of ["dist/server-bundle", "dist/renderer", "assets"])
  copyTree(dir, join(dest, dir));
pruneGenerated(
  "renderer",
  /-[A-Z0-9]{8}\.png$/,
  new Set(readdirSync("dist/renderer")),
);
// Only package code belonging to this checkout, even when dist contains older builds.
for (const folder of ["desktop", "shared"]) {
  const dir = join(dest, "dist", folder);
  mkdirSync(dir, { recursive: true });
  const current = new Set();
  for (const source of readdirSync(folder).filter(
    (f) => f.endsWith(".ts") && !f.endsWith(".d.ts"),
  )) {
    const file = source.slice(0, -3) + ".js";
    copyFileSync(join("dist", folder, file), join(dir, file));
    current.add(file);
  }
  pruneGenerated(folder, /\.js$/, current);
}
copyTree("node_modules/@napi-rs", join(dest, "node_modules/@napi-rs"));
for (const moduleName of [
  "@deno/win32-x64",
  "@discordjs/voice",
  "@snazzah",
  "prism-media",
  "opusscript",
  "ws",
  "tslib",
  "discord-api-types",
  "contence-ffmpeg-win32-x64",
])
  copyTree(
    join("node_modules", moduleName),
    join(dest, "node_modules", moduleName),
  );
const {
  name,
  version,
  main,
  productName,
  license,
} = require("../package.json");
// Electron owns the LICENSE file in the application root.
for (const file of [
  "LICENSE",
  "THIRD_PARTY_NOTICES.md",
  "THIRD_PARTY_LICENSES.txt",
])
  copyFileSync(file, join(dest, file));
writeFileSync(
  join(dest, "package.json"),
  JSON.stringify({ name, version, main, productName, license }),
);

const helper = require("../dist/desktop/youtubeAudio.js");
const cached = join("work", "yt-dlp.exe");
helper
  .binary(require("node:fs").existsSync(cached) ? cached : undefined)
  .then((bytes) =>
    writeFileSync(join(dest, "dist", "desktop", "yt-dlp.exe"), bytes),
  )
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
