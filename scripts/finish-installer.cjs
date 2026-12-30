const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { version, productName } = require("../package.json");
const exe = path.resolve("work", "signed", "DBM-Setup-" + version + ".exe");

// Use the SHA-256 printed by the trusted signing job, not a local download.
const hash = process.argv[2];
if (!/^[0-9a-f]{64}$/i.test(hash || ""))
  throw Error("Укажите SHA-256 из журнала задачи SignPath.");
execFileSync(
  path.join(
    process.env.SystemRoot,
    "System32/WindowsPowerShell/v1.0/powershell.exe",
  ),
  [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    `
    $ErrorActionPreference = 'Stop'
    $env:PSModulePath = "$PSHOME/Modules"
    $file = Get-Item -LiteralPath $env:DBM_EXE
    $sig = Get-AuthenticodeSignature -LiteralPath $file.FullName
    if ($sig.Status -ne 'Valid' -or $sig.SignatureType -ne 'Authenticode' -or
        !$sig.TimeStamperCertificate) { throw 'Invalid Authenticode signature or timestamp' }
    if ($file.VersionInfo.ProductName -ne $env:DBM_PRODUCT -or
        $file.VersionInfo.ProductVersion -ne $env:DBM_VERSION) { throw 'Unexpected installer' }
    if ((Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash -ne $env:DBM_HASH) {
      throw 'Signed installer hash mismatch'
    }
    $sig.SignerCertificate.Subject
  `,
  ],
  {
    windowsHide: true,
    stdio: "inherit",
    env: {
      ...process.env,
      DBM_EXE: exe,
      DBM_PRODUCT: productName,
      DBM_VERSION: version,
      DBM_HASH: hash,
    },
  },
);
const key = fs.readFileSync(process.env.DBM_SIGN_KEY || "work/sign.pem");
require("./update-signature.cjs")(exe, key).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
