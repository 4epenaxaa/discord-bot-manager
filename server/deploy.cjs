// Executed through authenticated owner SSH. Only the JSON input travels over stdin.
const fs = require("node:fs");
const { join } = require("node:path");
const { execFileSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const { setTimeout: wait } = require("node:timers/promises");
const runtime = fs.existsSync("/opt/dbm-node-22.23.4/bin/node")
  ? "/opt/dbm-node-22.23.4/bin"
  : "/usr/bin";
const node = runtime + "/node",
  npm = runtime + "/npm";
const units = "/etc/systemd/system";
function run(bin, ...args) {
  return execFileSync(bin, args, {
    encoding: "utf8",
    timeout: 90000,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}
function system(...args) {
  return run("/usr/bin/systemctl", ...args);
}
function write(path, value, mode = 0o600) {
  const temp = path + "." + randomUUID();
  fs.writeFileSync(temp, value, { flag: "wx", mode });
  fs.chmodSync(temp, mode);
  fs.renameSync(temp, path);
}
function link(path, target) {
  const temp = path + "." + randomUUID();
  fs.symlinkSync(target, temp);
  fs.renameSync(temp, path);
}
function unitText(name, dir) {
  return `[Unit]
Description=Discord Bot Manager ${name}
After=network-online.target
Wants=network-online.target

[Service]
User=dbm-${name}
WorkingDirectory=${dir}/current
LoadCredential=discord-token:${dir}/token
ExecStart=${node} ${dir}/current/manager.cjs run /var/lib/dbm-${name}/project.sqlite
RuntimeDirectory=dbm-${name}
StateDirectory=dbm-${name}
StateDirectoryMode=0700
Restart=on-failure
RestartSec=30
TimeoutStopSec=30
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
UMask=0077
LimitCORE=0

[Install]
WantedBy=multi-user.target
`;
}
function changeAccess(dir, name, list, user, role) {
  if (
    !/^[a-z_][a-z0-9_-]{0,31}$/.test(user) ||
    !["admin", "operator", "observer", "revoke"].includes(role)
  )
    throw Error("access");
  const old = list.find((x) => x.user === user);
  const uid =
    role === "revoke" ? old?.uid : Number(run("/usr/bin/id", "-u", user));
  if (
    !Number.isInteger(uid) ||
    uid < 1000 ||
    uid === 65534 ||
    (old && old.uid !== uid)
  )
    throw Error("account");
  const stem = "dbm-access-" + name + "-" + uid;
  const socket = stem + ".socket";
  const handler = stem + "@.service";
  const next = list.filter((x) => x.uid !== uid);
  const save = () => write(join(dir, "access.json"), JSON.stringify(next));
  if (role === "revoke") {
    save();
    system("disable", "--now", socket);
    for (const file of [socket, handler])
      fs.rmSync(join(units, file), { force: true });
    system("daemon-reload");
    return next;
  }
  write(
    join(units, socket),
    `[Socket]
ListenStream=/run/${stem}.sock
SocketUser=${uid}
SocketMode=0600
Accept=yes
RemoveOnStop=yes
MaxConnections=4
[Install]
WantedBy=sockets.target
`,
    0o644,
  );
  write(
    join(units, handler),
    `[Service]
ExecStart=${node} ${dir}/control.cjs ${name} ${uid}
StandardInput=socket
StandardOutput=socket
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
RuntimeMaxSec=60
`,
    0o644,
  );
  system("daemon-reload");
  system("enable", "--now", socket);
  next.push({ user, uid, role });
  save();
  return next;
}
async function activate(
  dir,
  target,
  active,
  controller,
  healthy,
  backup = () => {},
) {
  const current = join(dir, "current"),
    previous = join(dir, "previous");
  const old = fs.existsSync(current) ? fs.readlinkSync(current) : null;
  if (old) controller("stop");
  try {
    if (old) backup();
    link(current, target);
    if (active) {
      controller("start");
      if (!(await healthy())) throw Error("health");
    }
    if (old) link(previous, old);
  } catch (error) {
    controller("stop");
    if (old) {
      link(current, old);
      if (active) controller("start");
      throw Error("restored");
    }
    throw error;
  }
}
// Never send journal lines or credentials to the desktop.
function classify(log) {
  for (const line of log.split("\n").reverse()) {
    const code = line.match(
      /^DBM_FAILURE (token|network|rate|sqlite|gateway|permissions|credentials|module|identity|intents|heartbeat|database)$/,
    );
    if (code) return code[1];
    if (/status=203\/EXEC|Failed at step EXEC/.test(line)) return "executable";
    if (
      /status=200\/CHDIR|status=217\/USER|EACCES|Permission denied/.test(line)
    )
      return "permissions";
    if (/243\/CREDENTIALS|Failed to set up credentials/.test(line))
      return "credentials";
    if (
      /Cannot find module|MODULE_NOT_FOUND|Cannot find native binding/.test(
        line,
      )
    )
      return "module";
    if (/SQLITE_|database is locked/.test(line)) return "sqlite";
    if (/ENOTFOUND|ETIMEDOUT|ECONNRESET/.test(line)) return "network";
  }
  return /Операция не выполнена/.test(log) ? "legacy" : "health";
}
async function diagnose(unit, since) {
  let reason = "health";
  try {
    reason = classify(
      run(
        "/usr/bin/journalctl",
        "-u",
        unit,
        "--since",
        "@" + since,
        "-n",
        "80",
        "--no-pager",
        "-o",
        "cat",
      ),
    );
  } catch {}
  if (
    ["legacy", "health", "network", "gateway"].includes(reason) &&
    typeof fetch === "function"
  ) {
    try {
      const r = await fetch("https://discord.com/api/v10/gateway", {
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      if (r.status === 429) return "rate";
      if (!r.ok || !(await r.json()).url) return "blocked";
    } catch {
      return "network";
    }
  }
  return reason;
}
async function deploy(data) {
  const { name, action } = data;
  if (!/^[a-z][a-z0-9-]{0,23}$/.test(name) || process.getuid() !== 0)
    throw Error("access");
  const dir = "/opt/dbm-" + name,
    account = "dbm-" + name,
    unit = "dbm@" + name + ".service";
  const state = "/var/lib/" + account;
  const current = join(dir, "current"),
    previous = join(dir, "previous");
  const marker = join(dir, "bot-id");
  const retired = "/opt/.dbm-retired-" + name;
  const identity = () => {
    const entry = fs
      .readFileSync("/etc/passwd", "utf8")
      .split("\n")
      .find((x) => x.startsWith(account + ":"));
    const fields = entry?.split(":");
    if (
      !fields ||
      fields[6] !== "/usr/sbin/nologin" ||
      !Number(fields[2]) ||
      !Number(fields[3])
    )
      throw Error("layout");
    return entry;
  };
  if (action === "uninstall") {
    if (
      data.confirmation !== name ||
      typeof data.expectedBot !== "string" ||
      !/^\d{16,22}$/.test(data.expectedBot) ||
      fs.readFileSync(marker, "utf8") !== data.expectedBot
    )
      throw Error("changed");
    const file = join(units, unit);
    const entry = identity();
    const grants = JSON.parse(
      fs.readFileSync(join(dir, "access.json"), "utf8"),
    );
    if (!Array.isArray(grants) || grants.length) throw Error("grants");
    if (
      !fs.lstatSync(dir).isDirectory() ||
      fs.lstatSync(dir).uid !== 0 ||
      !fs.lstatSync(state).isDirectory() ||
      !fs.lstatSync(file).isFile() ||
      !fs
        .readFileSync(file, "utf8")
        .includes("LoadCredential=discord-token:" + dir + "/token\n") ||
      !fs.lstatSync(join(dir, "token")).isFile()
    )
      throw Error("layout");
    const suffix = "." + randomUUID();
    const archive = "/var/lib/.dbm-archive-" + name + suffix;
    const bundle = "/opt/.dbm-archive-" + name + suffix;
    fs.mkdirSync(archive, { mode: 0o700 });
    fs.mkdirSync(bundle, { mode: 0o700 });
    system("stop", unit);
    system("disable", unit);
    const moved = [];
    function move(a, b) {
      fs.renameSync(a, b);
      moved.push([a, b]);
    }
    try {
      move(state, join(archive, "data"));
      move(file, join(bundle, "unit"));
      move(dir, join(bundle, "app"));
      system("daemon-reload");
      write(retired, entry);
      fs.unlinkSync(join(bundle, "app", "token"));
    } catch (error) {
      for (const [a, b] of moved.reverse()) fs.renameSync(b, a);
      system("daemon-reload");
      throw error;
    }
    return {
      state: "removed",
      discord: false,
      role: "owner",
      archive: join(archive, "data"),
    };
  }
  const first = action === "install";
  const reuse = first && fs.existsSync(retired);
  if (reuse && fs.readFileSync(retired, "utf8") !== identity())
    throw Error("layout");
  if (first) {
    if (
      !reuse &&
      (fs
        .readFileSync("/etc/passwd", "utf8")
        .split("\n")
        .some((line) => line.startsWith(account + ":")) ||
        fs
          .readFileSync("/etc/group", "utf8")
          .split("\n")
          .some((line) => line.startsWith(account + ":")))
    )
      throw Error("exists");
    if (
      !/^\d{16,22}$/.test(data.bot) ||
      !data.database ||
      !/^[a-zA-Z0-9._-]{30,256}$/.test(data.token)
    )
      throw Error("input");
    if (
      [dir, state, join(units, unit)].some((x) => fs.existsSync(x)) ||
      system("show", "-p", "LoadState", "--value", unit) !== "not-found"
    )
      throw Error("exists");
  } else if (!fs.existsSync(marker)) throw Error("missing");
  if (first || action === "update") {
    if (!fs.existsSync(npm) || !fs.existsSync("/run/systemd/system"))
      throw Error("runtime");
    if (first) fs.mkdirSync(dir, { mode: 0o755 });
    fs.chmodSync(dir, 0o755);
  }
  if (action === "update" && !first) {
    if (
      data.expectedBot &&
      (fs.readFileSync(marker, "utf8") !== data.expectedBot ||
        service(name, "status").state !== "active")
    )
      throw Error("changed");
    const installed = JSON.parse(
      fs.readFileSync(join(current, "package.json"), "utf8"),
    ).version;
    const incoming = JSON.parse(data.files["package.json"]).version;
    if (
      typeof installed === "string" &&
      /^\d+\.\d+\.\d+$/.test(installed) &&
      (!/^\d+\.\d+\.\d+$/.test(incoming) ||
        installed.localeCompare(incoming, "en", { numeric: true }) > 0)
    )
      throw Error("newer");
  }
  const role = "owner";
  let grants = first
    ? []
    : JSON.parse(fs.readFileSync(join(dir, "access.json"), "utf8"));
  if (action === "access")
    grants = changeAccess(dir, name, grants, data.user, data.role);
  let release;
  if (first || action === "update") {
    release = fs.mkdtempSync(join(dir, "release-"));
    try {
      for (const file of ["manager.cjs", "package.json", "package-lock.json"])
        write(join(release, file), data.files[file], 0o644);
      for (const file of [
        "LICENSE",
        "THIRD_PARTY_NOTICES.md",
        "THIRD_PARTY_LICENSES.txt",
      ])
        if (typeof data.files[file] === "string")
          write(join(release, file), data.files[file], 0o644);
      const env = {
        PATH: runtime + ":/usr/bin:/bin",
        HOME: "/root",
        NODE_ENV: "production",
      };
      execFileSync(
        npm,
        ["ci", "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund"],
        { cwd: release, env, timeout: 180000, stdio: "ignore" },
      );
      execFileSync(node, ["manager.cjs", "--help"], {
        cwd: release,
        env,
        timeout: 20000,
        stdio: "ignore",
      });
      fs.chmodSync(release, 0o755);
    } catch {
      fs.rmSync(release, { recursive: true, force: true });
      if (first) fs.rmdirSync(dir);
      throw Error("dependencies");
    }
  }
  if (first) {
    if (!reuse)
      run(
        "/usr/sbin/useradd",
        "--system",
        "--user-group",
        "--no-create-home",
        "--shell",
        "/usr/sbin/nologin",
        account,
      );
    fs.mkdirSync(state, { mode: 0o700 });
    const db = join(state, "project.sqlite");
    write(db, Buffer.from(data.database, "base64"));
    const uid = Number(run("/usr/bin/id", "-u", account)),
      gid = Number(run("/usr/bin/id", "-g", account));
    fs.chownSync(db, uid, gid);
    fs.chownSync(state, uid, gid);
    write(join(dir, "token"), data.token);
    write(join(dir, "access.json"), "[]");
    write(join(dir, "control.cjs"), data.files["control.cjs"]);
    write(join(units, unit), unitText(name, dir), 0o644);
    write(marker, data.bot);
    if (reuse) fs.unlinkSync(retired);
    system("daemon-reload");
  }
  const { service } = require(join(dir, "control.cjs"));
  let receipt;
  if (data.transfer) {
    const t = data.transfer;
    if (t.bot !== fs.readFileSync(marker, "utf8")) throw Error("changed");
    if (
      (action === "stop" && t.direction !== "pull") ||
      (action === "start" && t.direction !== "push") ||
      !["start", "stop"].includes(action)
    )
      throw Error("sync");
    if (!/^\d{16,22}$/.test(t.bot)) throw Error("changed");
    const [major, minor, patch] = String(
      JSON.parse(fs.readFileSync(join(current, "package.json"), "utf8"))
        .version,
    )
      .split(".")
      .map(Number);
    if (
      !(
        major > 0 ||
        (major === 0 && (minor > 28 || (minor === 28 && patch >= 3)))
      )
    )
      throw Error("sync");
    if (action === "stop") {
      system("stop", unit);
      system("disable", unit);
    }
    if (service(name, "status").state !== "inactive") throw Error("sync");
    try {
      const answer = execFileSync(
        "/usr/sbin/runuser",
        [
          "-u",
          account,
          "--",
          node,
          join(current, "manager.cjs"),
          "backup",
          name,
        ],
        {
          encoding: "utf8",
          timeout: 180000,
          maxBuffer: 365 * 1024 * 1024,
          stdio: ["pipe", "pipe", "ignore"],
          input: JSON.stringify({ action: "handoff", transfer: t }),
        },
      );
      receipt = JSON.parse(answer);
      if (action === "start" && !receipt.conflict && receipt.hash !== t.source)
        throw Error("sync");
      if (
        !/^[a-f0-9]{64}$/.test(receipt.hash) ||
        (action === "stop" && !receipt.data) ||
        service(name, "status").state !== "inactive"
      )
        throw Error("sync");
    } catch {
      throw Error("sync");
    }
    if (receipt.conflict || action === "stop")
      return { role, bot: t.bot, discord: false, state: "inactive", receipt };
  }
  let since = 0;
  async function waitForDiscord() {
    for (let n = 0; n < 120; n++) {
      await wait(1000);
      const state = service(name, "status");
      if (state.discord) return true;
      if (state.state === "failed" || state.state === "inactive") break;
      if (
        n >= 2 &&
        state.state === "activating" &&
        system("show", "-p", "SubState", "--value", unit) === "auto-restart"
      )
        break;
    }
    return false;
  }
  if (first || action === "update" || action === "rollback") {
    if (action === "rollback") {
      if (!fs.existsSync(previous)) throw Error("previous");
      release = fs.readlinkSync(previous);
    }
    const active =
      first || ["active", "activating"].includes(service(name, "status").state);
    try {
      await activate(
        dir,
        release,
        active,
        (verb) => {
          if (verb === "start") since = Math.floor(Date.now() / 1000);
          system(verb, unit);
        },
        waitForDiscord,
        () => {
          // The service is stopped. Do not follow links in the writable state directory as root.
          const db = join(state, "project.sqlite");
          if (fs.existsSync(db + "-wal") || fs.existsSync(db + "-journal"))
            throw Error("database");
          const fd = fs.openSync(
            db,
            fs.constants.O_RDONLY |
              fs.constants.O_NOFOLLOW |
              fs.constants.O_NONBLOCK,
          );
          try {
            if (!fs.fstatSync(fd).isFile()) throw Error("database");
            write(join(dir, "before-switch.sqlite"), fs.readFileSync(fd));
          } finally {
            fs.closeSync(fd);
          }
        },
      );
    } catch (error) {
      if (first && error.message === "health")
        throw Error(await diagnose(unit, since));
      throw error;
    }
    if (first) system("enable", unit);
  }
  since = Math.floor(Date.now() / 1000);
  let status = service(
    name,
    ["start", "stop", "restart"].includes(action) ? action : "status",
  );
  if (action === "start" || action === "restart") {
    if (!status.discord && !(await waitForDiscord())) {
      const reason = await diagnose(unit, since);
      system("stop", unit);
      throw Error(reason);
    }
    status = service(name, "status");
    system("enable", unit);
  }
  if (action === "stop") system("disable", unit);
  return {
    ...status,
    receipt,
    issue:
      action === "status" && !status.discord
        ? await diagnose(unit, Math.floor(Date.now() / 1000) - 86400)
        : undefined,
    role,
    grants,
    bot: fs.readFileSync(marker, "utf8"),
    version: JSON.parse(fs.readFileSync(join(current, "package.json"), "utf8"))
      .version,
    previous: fs.existsSync(previous),
  };
}
module.exports = { activate, unitText, deploy, classify };
if (process.argv[1] === "dbm-owner") {
  process.umask(0o022);
  deploy(JSON.parse(fs.readFileSync(0, "utf8")))
    .then((value) => console.log(JSON.stringify(value)))
    .catch((error) => {
      const known = [
        "sync",
        "changed",
        "grants",
        "layout",
        "account",
        "access",
        "exists",
        "missing",
        "runtime",
        "dependencies",
        "previous",
        "health",
        "token",
        "network",
        "rate",
        "sqlite",
        "gateway",
        "permissions",
        "credentials",
        "module",
        "identity",
        "intents",
        "heartbeat",
        "database",
        "legacy",
        "blocked",
        "executable",
        "newer",
        "restored",
      ];
      console.log(
        JSON.stringify({
          error: known.includes(error.message) ? error.message : "operation",
        }),
      );
    });
}
