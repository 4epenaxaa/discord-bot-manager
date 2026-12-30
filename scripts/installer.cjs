const fs = require("node:fs"),
  crypto = require("node:crypto"),
  path = require("node:path"),
  { execFileSync } = require("node:child_process");
const { version, productName } = require("../package.json");
const dir = path.resolve("release", version),
  app = path.join(dir, productName),
  exe = path.join(dir, "DBM-Setup-" + version + ".exe");
const zip = path.resolve("work", "payload030.zip"),
  remove = path.join(app, "Uninstall.exe");
const key = fs.readFileSync(process.env.DBM_SIGN_KEY || "work/sign.pem");
const { checkUpdate } = require("../dist/desktop/update");
const compile = (file, ...args) =>
  execFileSync(
    path.join(
      process.env.SystemRoot,
      "Microsoft.NET",
      "Framework64",
      "v4.0.30319",
      "csc.exe",
    ),
    [
      "/nologo",
      "/optimize+",
      "/codepage:65001",
      "/target:winexe",
      "/win32manifest:" + path.resolve("scripts/Setup.manifest"),
      "/r:System.IO.Compression.dll",
      "/r:System.IO.Compression.FileSystem.dll",
      "/out:" + file,
      ...args,
      path.resolve("scripts/Setup.cs"),
      path.resolve("work/Build.cs"),
    ],
    { stdio: "inherit", windowsHide: true },
  );
fs.mkdirSync("work", { recursive: true });
fs.writeFileSync(
  "work/Build.cs",
  '[assembly:System.Reflection.AssemblyVersion("' +
    version +
    '")] class Build {public const string Value="' +
    version +
    '";}',
);
try {
  compile(remove, "/define:REMOVE");
  fs.rmSync(zip, { force: true });
  execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression.FileSystem;[IO.Compression.ZipFile]::CreateFromDirectory($env:DBM_SRC,$env:DBM_ZIP,[IO.Compression.CompressionLevel]::Fastest,$false)",
    ],
    {
      env: { ...process.env, DBM_SRC: app, DBM_ZIP: zip },
      stdio: "inherit",
      windowsHide: true,
    },
  );
  compile(exe, "/resource:" + zip + ",Payload");
} finally {
  fs.rmSync("work/Build.cs", { force: true });
  fs.rmSync(remove, { force: true });
  fs.rmSync(zip, { force: true });
}
async function sign() {
  const hash = crypto.createHash("sha256");
  for await (const part of fs.createReadStream(exe)) hash.update(part);
  const proof = crypto
    .sign(
      null,
      Buffer.from("DBM-win-x64:" + version + ":" + hash.digest("hex")),
      key,
    )
    .toString("base64");
  fs.writeFileSync(exe + ".sig", JSON.stringify({ version, proof }));
  if ((await checkUpdate(exe, exe + ".sig", "0.0.0")) !== version)
    throw Error("version");
  console.log("Signature OK", exe);
  execFileSync(exe, ["/test"], { windowsHide: true, stdio: "inherit" });
  console.log("Installer self-test OK");
}
sign().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
