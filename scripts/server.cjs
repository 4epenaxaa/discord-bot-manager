const { buildSync } = require("esbuild");
const { mkdirSync, copyFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const out = "release/server-" + require("../package.json").version;
mkdirSync(out, { recursive: true });
buildSync({
  entryPoints: ["server/main.ts"],
  platform: "node",
  bundle: true,
  packages: "external",
  outfile: join(out, "manager.cjs"),
});
const {
  name,
  version,
  license,
  dependencies,
  optionalDependencies,
} = require("../package.json");
writeFileSync(
  join(out, "package.json"),
  JSON.stringify(
    {
      name,
      version,
      license,
      private: true,
      dependencies,
      optionalDependencies,
    },
    null,
    2,
  ),
);
copyFileSync("package-lock.json", join(out, "package-lock.json"));
for (const file of [
  "LICENSE",
  "THIRD_PARTY_NOTICES.md",
  "THIRD_PARTY_LICENSES.txt",
])
  copyFileSync(file, join(out, file));
for (const file of ["dbm@.service", "README.md", "deploy.cjs", "control.cjs"])
  copyFileSync(join("server", file), join(out, file));
