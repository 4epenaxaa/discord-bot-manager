// One request per connection. Only systemd opens the socket for the selected UID.
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const { join } = require("node:path");
const permissions = {
  observer: ["status"],
  operator: ["status", "restart"],
  admin: ["status", "start", "stop", "restart"],
};
function allowed(role, action) {
  return Object.hasOwn(permissions, role) && permissions[role].includes(action);
}
function service(name, action, run = execFileSync) {
  if (!/^[a-z][a-z0-9-]{0,23}$/.test(name) || !allowed("admin", action))
    throw Error("denied");
  const unit = "dbm@" + name + ".service";
  if (action !== "status")
    run("/usr/bin/systemctl", [action, unit], {
      timeout: 50000,
      stdio: "ignore",
    });
  const state = String(
    run("/usr/bin/systemctl", [
      "show",
      "--property=ActiveState",
      "--value",
      unit,
    ]),
  ).trim();
  let discord = false;
  try {
    discord =
      state === "active" &&
      Date.now() - fs.statSync("/run/dbm-" + name + "/online").mtimeMs < 15000;
  } catch {}
  return { state, discord };
}
function authorize(dir, uid, action) {
  const grants = JSON.parse(fs.readFileSync(join(dir, "access.json"), "utf8"));
  const grant = grants.find((g) => String(g.uid) === uid);
  if (!grant || !allowed(grant.role, action)) throw Error("denied");
  return grant.role;
}
if (require.main === module) {
  const [name, uid] = process.argv.slice(2);
  let line = "";
  const timer = setTimeout(() => process.exit(1), 5000);
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => {
    line += chunk;
    if (line.length > 32) process.exit(1);
    if (!line.includes("\n")) return;
    clearTimeout(timer);
    process.stdin.pause();
    try {
      const action = line.trim();
      const role = authorize(__dirname, uid, action);
      process.stdout.write(
        JSON.stringify({ ...service(name, action), role }) + "\n",
        () => process.exit(0),
      );
    } catch {
      process.exit(1);
    }
  });
}
module.exports = { service, authorize, allowed };
