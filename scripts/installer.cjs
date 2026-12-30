const fs = require("node:fs"),
  path = require("node:path"),
  { execFileSync } = require("node:child_process");
const { version, productName } = require("../package.json");
const prepare = process.argv[2] === "--prepare";
const dir = path.resolve("release", version),
  app = path.join(dir, productName),
  exe = path.join(
    prepare ? path.resolve("work", "unsigned") : dir,
    "DBM-Setup-" + version + ".exe",
  );
const zip = path.resolve("work", "payload030.zip"),
  remove = path.join(app, "Uninstall.exe");
const key = prepare
  ? null
  : fs.readFileSync(process.env.DBM_SIGN_KEY || "work/sign.pem");
fs.mkdirSync(path.dirname(exe), { recursive: true });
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
    '")] [assembly:System.Reflection.AssemblyProduct("Discord Bot Manager")] [assembly:System.Reflection.AssemblyTitle("Discord Bot Manager Setup")] [assembly:System.Reflection.AssemblyInformationalVersion("' +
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
if (prepare) {
  execFileSync(exe, ["/test"], { windowsHide: true, stdio: "inherit" });
  console.log("Prepared for Authenticode", exe);
} else {
  require("./update-signature.cjs")(exe, key).catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}
