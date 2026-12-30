const fs = require("node:fs");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { checkUpdate } = require("../dist/desktop/update");
const { version } = require("../package.json");

async function sign(exe, key) {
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

module.exports = sign;
