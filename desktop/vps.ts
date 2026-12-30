import { execFile } from "node:child_process";
import { identify, executeSSH, fingerprint } from "./ssh";
import type { Login } from "../shared/vps";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { isIP } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { DatabaseSync } from "node:sqlite";
import type { Host, Check, VpsRequest, VpsResult } from "../shared/vps";

function endpoint(input: Host) {
  const host = input.host.trim(),
    user = input.user.trim(),
    instance = input.instance.trim();
  if (
    !isIP(host) &&
    (!host ||
      host.length > 253 ||
      /^[\d.]+$/.test(host) ||
      !host
        .split(".")
        .every((x) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(x)))
  )
    throw Error("Укажите IP или доменное имя без протокола.");
  if (
    host.includes("%") ||
    !Number.isInteger(input.port) ||
    input.port < 1 ||
    input.port > 65535
  )
    throw Error("Проверьте адрес и порт SSH.");
  if (
    !/^[a-z_][a-z0-9_-]{0,31}$/.test(user) ||
    !/^[a-z][a-z0-9-]{0,23}$/.test(instance)
  )
    throw Error(
      "Проверьте логин и имя экземпляра. Используйте строчные латинские буквы и цифры.",
    );
  return { host, user, instance, port: input.port };
}
export function normalize(input: Host): Host {
  const { host, user, instance } = endpoint(input);
  const match =
    /^ssh-ed25519[ \t]+([A-Za-z0-9+/]{68})(?:[ \t]+[^\r\n]*)?$/.exec(
      input.key.trim(),
    );
  if (
    !match ||
    !Buffer.from(match[1], "base64")
      .subarray(0, 19)
      .equals(Buffer.from("0000000b7373682d6564323535313900000020", "hex"))
  )
    throw Error("Нужен публичный ключ сервера SSH Ed25519 из консоли VPS.");
  return {
    host,
    user,
    instance,
    port: input.port,
    key: "ssh-ed25519 " + match[1],
  };
}
const run = promisify(execFile);
async function invoke(args: string[], cwd: string, payload?: string) {
  const exe =
    process.platform === "win32"
      ? join(
          process.env.SystemRoot ?? "C:\\Windows",
          "System32",
          "OpenSSH",
          "ssh.exe",
        )
      : "/usr/bin/ssh";
  const job = run(exe, args, {
    cwd,
    timeout: payload ? 360000 : 18000,
    maxBuffer: args.at(-1)?.match(/manager\.cjs backup |dbm-owner dbm-sync/)
      ? 365 * 1024 * 1024
      : args.at(-1)?.endsWith(" dbm-panel")
        ? 50 * 1024 * 1024
        : 16384,
    windowsHide: true,
    env: { ...process.env, LC_ALL: "C" },
  });
  job.child.stdin?.on("error", () => {});
  job.child.stdin?.end(payload);
  return job;
}

export async function inspect(
  input: Host,
  execute: (
    args: string[],
    cwd: string,
  ) => Promise<{ stdout: string }> = invoke,
  login?: Login,
): Promise<Check> {
  const h = normalize(input);
  const script = probeScript(h.instance);
  const stdout = await viaSSH(h, script, undefined, execute, login);
  return parseCheck(h, stdout);
}
export async function viaSSH(
  input: Host,
  script: string,
  payload?: string,
  execute: (
    args: string[],
    cwd: string,
    payload?: string,
  ) => Promise<{ stdout: string }> = invoke,
  login?: Login,
) {
  const h = normalize(input);
  if (login) return executeSSH(h, login, script, payload);
  const folder = await mkdtemp(join(tmpdir(), "dbm-ssh-"));
  try {
    await writeFile(join(folder, "known_hosts"), "dbm-vps " + h.key + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    const options = [
      "HostKeyAlias=dbm-vps",
      "HostKeyAlgorithms=ssh-ed25519",
      "UserKnownHostsFile=known_hosts",
      "GlobalKnownHostsFile=none",
      "StrictHostKeyChecking=yes",
      "UpdateHostKeys=no",
      "CheckHostIP=no",
      "BatchMode=yes",
      "PreferredAuthentications=publickey",
      "IdentityFile=none",
      "ConnectTimeout=8",
      "ForwardAgent=no",
      "ClearAllForwardings=yes",
    ];

    const { stdout } = await execute(
      [
        "-F",
        "none",
        "-T",
        "-a",
        "-x",
        ...options.flatMap((x) => ["-o", x]),
        "-p",
        String(h.port),
        "-l",
        h.user,
        h.host,
        script,
      ],
      folder,
      payload,
    );
    return stdout;
  } catch (err) {
    const { stderr = "" } = err as { stderr?: string };
    if (/sudo:|sudoers/.test(stderr))
      throw Error(
        "Для управления через ключ нужен root или sudo без пароля. Для делегированного доступа выберите режим участника.",
      );
    if (
      /node: not found|node: No such file|node: command not found/.test(stderr)
    )
      throw Error("Установите Node.js 22.23.4 и npm в /usr/bin.");
    if (payload && !/host key|identification|permission denied/i.test(stderr))
      throw Error(
        "Нет ответа службы. Проверьте права, Node.js и состояние VPS перед повтором.",
      );
    return sshError(err);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
function probeScript(instance: string) {
  const script = [
    "set -e",
    "os=$(sed -n 's/^PRETTY_NAME=//p' /etc/os-release | tr -d '\"')",
    "bin=/usr/bin; if test -x /opt/dbm-node-22.23.4/bin/node; then bin=/opt/dbm-node-22.23.4/bin; fi",
    "nodever=$($bin/node --version 2>/dev/null || echo missing)",
    "if test -x $bin/npm; then npm=yes; else npm=no; fi",
    "if test -d /run/systemd/system; then init=yes; else init=no; fi",
    "state=$(systemctl is-active dbm@" +
      instance +
      ".service 2>/dev/null || true)",
    'printf \'DBM_CHECK\\n%s\\n%s\\n%s\\n%s\\n%s\\n\' "$os" "$nodever" "$init" "${state:-unknown}" "$npm"',
  ].join("\n");
  return script;
}
function parseCheck(h: Host, stdout: string): Check {
  const lines = stdout.trim().split(/\r?\n/).slice(-6);
  if (
    lines.length !== 6 ||
    lines[0] !== "DBM_CHECK" ||
    lines.some((x) => !x || x.length > 120 || /[\x00-\x1f]/.test(x))
  )
    throw Error("Сервер вернул неполный ответ.");
  return {
    os: lines[1],
    node: lines[2],
    systemd: lines[3] === "yes",
    service: lines[4],
    npm: lines[5] === "yes",
    fingerprint: fingerprint(h.key),
  };
}
function sshError(err: unknown): never {
  const { code, stderr = "" } = err as { code?: string; stderr?: string };
  if (code === "ENOENT")
    throw Error(
      "Установите клиент OpenSSH в дополнительных компонентах Windows.",
    );
  if (
    /host key verification|host identification|no matching host key/i.test(
      stderr,
    )
  )
    throw Error(
      "Ключ сервера не совпал или Ed25519 недоступен. Сверьте ключ через консоль VPS.",
    );
  if (/permission denied/i.test(stderr))
    throw Error("SSH отклонил вход. Проверьте логин и ключи в ssh-agent.");
  throw Error(
    "Не удалось проверить VPS. Проверьте адрес, порт и доступность SSH.",
  );
}

export class VpsProfiles {
  private busy = new Set<number>();
  private sessionChecks = new Set<number>();
  checkingSession(id: number) {
    return this.sessionChecks.has(id);
  }
  constructor(
    private db: DatabaseSync,
    private probe: (host: Host, login?: Login) => Promise<Check> = (
      host,
      login,
    ) => inspect(host, undefined, login),
  ) {
    db.exec(
      "CREATE TABLE IF NOT EXISTS vps(project INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE, data TEXT NOT NULL)",
    );
    db.exec(
      "CREATE TABLE IF NOT EXISTS vps_running(project INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE)",
    );
    db.exec(
      "CREATE TABLE IF NOT EXISTS vps_password(project INTEGER PRIMARY KEY REFERENCES vps(project) ON DELETE CASCADE, secret TEXT NOT NULL)",
    );
  }
  hasPassword(id: number) {
    return !!this.db
      .prepare("SELECT 1 FROM vps_password WHERE project=?")
      .get(id);
  }
  private forgetPassword(id: number) {
    this.db.prepare("DELETE FROM vps_password WHERE project=?").run(id);
  }
  reserved(id: number) {
    return !!this.db
      .prepare("SELECT 1 FROM vps_running WHERE project=?")
      .get(id);
  }
  reserve(id: number) {
    this.db.prepare("INSERT OR IGNORE INTO vps_running VALUES(?)").run(id);
  }
  release(id: number) {
    this.db.prepare("DELETE FROM vps_running WHERE project=?").run(id);
  }
  async handle(
    request: VpsRequest,
    operate?: (
      task: import("../shared/vps").Task,
    ) => Promise<import("../shared/vps").Remote>,
    vault?: import("./backupFormat").Vault,
  ): Promise<VpsResult> {
    const id = request.project;
    if (
      !Number.isSafeInteger(id) ||
      !this.db.prepare("SELECT 1 FROM projects WHERE id=?").get(id)
    )
      throw Error("Проект не найден");
    if (request.type === "read") {
      const row = this.db
        .prepare("SELECT data FROM vps WHERE project=?")
        .get(id);
      return row
        ? { host: JSON.parse(String(row.data)), reserved: this.reserved(id) }
        : {};
    }
    if (this.busy.has(id)) throw Error("Проверка уже выполняется.");
    if (request.type === "forgetPassword") {
      this.forgetPassword(id);
      return {};
    }
    const passwordFor = async (host: Host): Promise<Login> => {
      const row = this.db
        .prepare(
          "SELECT secret FROM vps_password JOIN vps USING(project) WHERE project=? AND data=?",
        )
        .get(id, JSON.stringify(host));
      if (row && vault) {
        try {
          const data = JSON.parse(await vault("open", String(row.secret)));
          if (
            data.project === id &&
            JSON.stringify(data.host) === JSON.stringify(host) &&
            typeof data.password === "string"
          )
            return { method: "password", password: data.password };
        } catch {
          /* Require manual sign-in if Windows cannot unlock the password. */
        }
      }
      throw Error("Сохранённый пароль недоступен. Введите пароль SSH заново.");
    };
    if (request.type === "identify") {
      this.busy.add(id);
      try {
        const key = await identify({ ...endpoint(request.host), key: "" });
        return { identity: { key, fingerprint: fingerprint(key) } };
      } finally {
        this.busy.delete(id);
      }
    }
    if (request.type === "release") {
      this.release(id);
      return this.handle({ type: "read", project: id });
    }
    if (request.type === "forget") {
      if (this.reserved(id)) throw Error("Сначала остановите службу VPS.");
      this.db.prepare("DELETE FROM vps WHERE project=?").run(id);
      return {};
    }
    if (request.type === "operate" && operate) {
      const row = this.db
        .prepare("SELECT data FROM vps WHERE project=?")
        .get(id);
      const saved = row ? { host: JSON.parse(String(row.data)) } : {};
      if (
        !saved.host ||
        JSON.stringify(normalize(saved.host)) !==
          JSON.stringify(normalize(request.host))
      )
        throw Error("Сначала проверьте параметры VPS.");
      this.assertIdle(id);
      this.busy.add(id);
      if (
        request.action === "status" &&
        request.useSession &&
        !request.delegated
      )
        this.sessionChecks.add(id);
      try {
        return {
          host: saved.host,
          remote: await operate({
            ...request,
            host: normalize(saved.host),
            login: request.useSaved
              ? await passwordFor(normalize(saved.host))
              : request.login,
          }),
        };
      } finally {
        this.sessionChecks.delete(id);
        this.busy.delete(id);
      }
    }
    if (request.type !== "check") throw Error("Неизвестная операция VPS");
    this.busy.add(id);
    try {
      const host = normalize(request.host);
      if (this.reserved(id)) {
        const existing = await this.handle({ type: "read", project: id });
        if (
          !existing.host ||
          JSON.stringify(normalize(existing.host)) !== JSON.stringify(host)
        )
          throw Error("Сначала остановите прежний экземпляр VPS.");
      }
      const login = request.useSaved ? await passwordFor(host) : request.login;
      const check = await this.probe(host, login);
      let secret: string | undefined;
      if (
        !request.useSaved &&
        request.remember &&
        login?.method === "password"
      ) {
        if (!vault) throw Error("Хранилище паролей недоступно.");
        secret = await vault(
          "seal",
          JSON.stringify({ project: id, host, password: login.password }),
        );
      }
      const data = JSON.stringify(host);
      this.db.exec("SAVEPOINT save_vps");
      try {
        const previous = this.db
          .prepare("SELECT data FROM vps WHERE project=?")
          .get(id);
        if (
          previous?.data !== data ||
          (!request.useSaved && login?.method === "password")
        )
          this.forgetPassword(id);
        this.db
          .prepare(
            "INSERT INTO vps(project,data) VALUES(?,?) ON CONFLICT(project) DO UPDATE SET data=excluded.data",
          )
          .run(id, data);
        if (secret)
          this.db
            .prepare("INSERT INTO vps_password(project,secret) VALUES(?,?)")
            .run(id, secret);
        this.db.exec("RELEASE save_vps");
      } catch (error) {
        this.db.exec("ROLLBACK TO save_vps; RELEASE save_vps");
        throw error;
      }
      return { host, check };
    } finally {
      this.busy.delete(id);
    }
  }
  assertIdle(id: number) {
    if (this.busy.has(id)) throw Error("Дождитесь окончания проверки VPS.");
  }
}
