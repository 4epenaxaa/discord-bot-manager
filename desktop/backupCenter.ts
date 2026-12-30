import { recover, inspectFile } from "./recovery";
import { exchange } from "./backupSSH";
import { apply } from "./restore";
import { digest } from "./backupCodec";
import { next, expired, configure } from "./backupSchedule";
import { randomUUID } from "node:crypto";
import { join, dirname } from "node:path";
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  renameSync,
  unlinkSync,
  statSync,
  existsSync,
  readdirSync,
  constants,
  copyFileSync,
} from "node:fs";
import {
  version,
  kinds,
  type BackupPage,
  type Request,
  type Policy,
  type Meta,
  type Kind,
} from "../shared/backup";
import { type Vault, checkDb } from "./backupFormat";
import { capture } from "./backupData";
import { encode, decode, read, locked } from "./backupCodec";
import type { Store } from "./store";
export function atomic(path: string, value: string | Buffer) {
  const tmp = path + "." + randomUUID() + ".tmp";
  try {
    writeFileSync(tmp, value, { flag: "wx", mode: 0o600, flush: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
      try {
        unlinkSync(tmp);
      } catch {}
    }
    throw error;
  }
  try {
    renameSync(tmp, path);
  } catch (error) {
    try {
      unlinkSync(tmp);
    } catch {}
    throw error;
  }
}
const pattern = /^(upgrade-)?[a-f0-9-]{36}\.dbmbak$/;
export class Center {
  problem = "";
  home: string;
  policy: Policy = {
    folders: [],
    start: false,
    exit: false,
    interval: 0,
    minutes: 180,
    keep: 10,
    days: 30,
    mb: 2048,
    last: 0,
    next: 0,
    status: "Нет запусков",
  };
  items: Meta[] = [];
  constructor(
    readonly path: string,
    readonly store: Store,
    readonly vault: Vault,
    readonly guard: (id: number) => void = () => {},
  ) {
    this.home = join(dirname(path), "backups");
    mkdirSync(this.home, { recursive: true, mode: 0o700 });
    const files = readdirSync(this.home, { withFileTypes: true })
      .filter((f) => f.isFile() && pattern.test(f.name))
      .map((f) => f.name);
    try {
      const index = JSON.parse(readFileSync(this.index, "utf8"));
      Object.assign(this.policy, index.policy);
      this.items = index.items
        .filter((m: Meta) => files.includes(m.id + ".dbmbak"))
        .map((m: Meta) => ({ ...m, file: this.file(m.id) }));
    } catch {}
    for (const f of files) {
      const id = f.slice(0, -7);
      if (!this.items.some((m) => m.id === id)) {
        const file = this.file(id),
          s = statSync(file);
        this.items.push({
          id,
          file,
          title: id.startsWith("upgrade-") ? kinds.upgrade : "Найденный архив",
          description: "",
          kind: id.startsWith("upgrade-") ? "upgrade" : "import",
          pin: true,
          at: s.mtimeMs,
          size: s.size,
          encrypted: !id.startsWith("upgrade-"),
          profiles: [],
        });
      }
    }
  }
  get index() {
    return join(this.home, "catalog.json");
  }
  file(id: string) {
    return join(this.home, id + ".dbmbak");
  }
  save() {
    atomic(
      this.index,
      JSON.stringify({ policy: this.policy, items: this.items }),
    );
  }
  get(id: string) {
    const m = this.items.find((x) => x.id === id);
    if (!m) throw Error("Копия не найдена.");
    return m;
  }
  put(b: Buffer, kind: Kind, title = "") {
    const encrypted = locked(b),
      a = encrypted ? undefined : decode(b);
    const id = randomUUID(),
      file = this.file(id),
      at = Date.now();
    atomic(file, b);
    const m: Meta = {
      id,
      file,
      title:
        title.trim() || kinds[kind] + " · " + new Date(at).toLocaleString("ru"),
      description: "",
      pin: false,
      kind,
      at,
      size: b.length,
      encrypted,
      profiles: a?.rows.projects.map((p) => String(p.name)) || [],
      checked: a ? at : undefined,
    };
    this.items.unshift(m);
    this.save();
    return m;
  }
  async tick(event: "start" | "exit" | "timer") {
    const p = this.policy;
    if (!(event !== "timer" && p[event]) && !(p.next && p.next <= Date.now()))
      return;
    try {
      checkDb(this.store.database);
      const m = this.put(encode(capture(this.store.database)), "auto");
      p.last = m.at;
      p.status = "Успешно";
      for (const folder of p.folders)
        try {
          copyFileSync(
            m.file,
            join(folder, m.id + ".dbmbak"),
            constants.COPYFILE_EXCL,
          );
        } catch {
          p.status = "Не удалось записать в " + folder;
        }
      for (const old of expired(this.items, p)) {
        unlinkSync(old.file);
        this.items = this.items.filter((x) => x !== old);
        for (const folder of p.folders) {
          const file = join(folder, old.id + ".dbmbak");
          try {
            if (existsSync(file)) unlinkSync(file);
          } catch {
            p.status = "Не удалось очистить " + folder;
          }
        }
      }
      if (p.next <= Date.now()) p.next = next(p);
      if (p.mirror && p.mirrorTarget) {
        try {
          await exchange(
            this,
            {
              op: "remote",
              action: "upload",
              id: m.id,
              project: p.mirror,
              password: "",
            },
            {
              target: p.mirrorTarget,
              archive: capture(this.store.database, undefined, p.mirror),
            },
          );
        } catch {
          p.status =
            "Локальная копия готова. Проверьте адрес VPS, бота и SSH-агент.";
        }
      }
    } catch (e) {
      p.status = (e as Error).message;
    }
    if (p.next <= Date.now()) p.next = next(p);
    try {
      this.save();
    } catch {}
  }
  async handle(t: Request, path?: string): Promise<BackupPage> {
    if (
      this.problem &&
      ["create", "policy", "remote", "addFolder", "removeFolder"].includes(t.op)
    )
      throw Error("Недоступно в аварийном режиме.");
    const db = this.store.database;
    let message = "",
      preview: BackupPage["preview"],
      remote: BackupPage["remote"];
    if (t.op === "remote") {
      remote = await exchange(this, t);
      message = "Операция на VPS завершена.";
    }
    if (t.op === "policy") {
      const policy = configure(this.policy, t.policy);
      policy.mirror = t.policy.mirror || 0;
      policy.mirrorTarget = undefined;
      if (policy.mirror) {
        const saved = await this.store.vps.handle({
          type: "read",
          project: policy.mirror,
        });
        if (!saved.host) throw Error("Настройте VPS выбранного профиля.");
        policy.mirrorTarget = JSON.stringify(saved.host);
      }
      this.policy = policy;
      this.save();
      message = "Расписание сохранено.";
    }
    if (
      t.op === "addFolder" &&
      path &&
      path !== this.home &&
      !this.policy.folders.includes(path)
    ) {
      this.policy.folders.push(path);
      this.save();
    }
    if (t.op === "removeFolder") {
      this.policy.folders.splice(t.index, 1);
      this.save();
    }
    if (t.op === "create") {
      const a = capture(db, t.groups, t.project);
      if (t.tokens) {
        if (typeof t.password !== "string" || t.password.trim().length < 8)
          throw Error("Укажите пароль.");
        const snapshot = a.rows.bots.map((bot) => ({
          id: String(bot.id),
          secret: this.store.credentials.secret(Number(bot.project)),
        }));
        a.tokens = Object.create(null) as Record<string, string>;
        for (const { id, secret } of snapshot) {
          if (secret) a.tokens[id] = await this.vault("open", secret);
        }
      }
      this.put(encode(a, t.password), "manual", t.title);
      message = "Копия создана.";
    }
    if (t.op === "import" && path) this.put(read(path), "import");
    if (t.op === "logs") {
      message = JSON.stringify(
        {
          version,
          problem: this.problem,
          status: this.policy.status,
          archives: this.items.length,
        },
        null,
        2,
      );
      if (path) writeFileSync(path, message, { flag: "wx" });
    }
    if (t.op === "latest") {
      message = "Исправных копий без пароля нет.";
      for (const m of [...this.items].sort((a, b) => b.at - a.at)) {
        try {
          const a = decode(read(m.file));
          apply(db, a, {
            groups: a.groups,
            mode: "replace",
            project: 0,
            conflict: "take",
            name: "",
          });
          message = "Последняя доступная копия · " + m.title;
          m.encrypted = false;
          this.items = [m, ...this.items.filter((x) => x !== m)];
          m.checked = Date.now();
          m.error = "";
          break;
        } catch {}
      }
    }
    if (t.op === "checkDb") {
      if (this.problem) inspectFile(this.path);
      else checkDb(db);
      message = "База прошла проверку.";
    }
    if ("id" in t && t.op !== "remote") {
      const m = this.get(t.id);
      if (t.op === "preview" || t.op === "restore") {
        const b = read(m.file),
          a = decode(b, t.password);
        const secrets = new Map<string, string>();
        if (t.op === "restore" && a.tokens)
          for (const bot of a.rows.bots) {
            if (t.options.project && bot.project !== t.options.project)
              continue;
            const value = a.tokens[String(bot.id)];
            if (typeof value === "string" && value)
              secrets.set(String(bot.id), await this.vault("seal", value));
          }
        const before = capture(db);
        const ticket = digest(
          Buffer.from(
            JSON.stringify([
              b.subarray(0, 32),
              t.options,
              before.rows,
              db.prepare("SELECT project,data FROM vps ORDER BY project").all(),
              db
                .prepare("SELECT project,secret FROM bots ORDER BY project")
                .all(),
            ]),
          ),
        ).toString("hex");
        if (t.op === "preview") {
          preview = apply(db, a, t.options);
          preview.ticket = ticket;
        } else {
          if (ticket !== t.ticket)
            throw Error("Данные изменились. Повторите просмотр.");
          for (const p of before.rows.projects) this.guard(Number(p.id));
          if (this.problem) {
            recover(this.path, a, t.options, secrets);
          } else {
            this.put(encode(before), "safety");
            apply(db, a, t.options, true, secrets);
          }
          message = "Восстановление завершено.";
        }
      }
      if (t.op === "edit") {
        Object.assign(m, {
          title: t.title.trim() || m.title,
          description: t.description,
          pin: t.pin,
        });
        this.save();
      }
      if (t.op === "delete") {
        if (m.pin) throw Error("Снимите закрепление.");
        unlinkSync(m.file);
        this.items = this.items.filter((x) => x !== m);
        this.save();
      }
      if (t.op === "duplicate")
        this.put(read(m.file), "manual", m.title + " · копия");
      if (t.op === "export" && path)
        copyFileSync(m.file, path, constants.COPYFILE_EXCL);
      if (t.op === "verify") {
        try {
          const a = decode(read(m.file), t.password);
          m.profiles = a.rows.projects.map((p) => String(p.name));
          m.error = "";
          message = "Архив проверен.";
        } catch (e) {
          m.error = (e as Error).message;
          message = m.error;
        }
        m.checked = Date.now();
        this.save();
      }
    }
    return {
      emergency: !!this.problem,
      items: this.items,
      home: this.home,
      policy: this.policy,
      size: existsSync(this.path) ? statSync(this.path).size : 0,
      message,
      preview,
      remote,
    };
  }
}
