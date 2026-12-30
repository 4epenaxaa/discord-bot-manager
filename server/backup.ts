import { serveTransfer, type Transfer } from "../desktop/handoff";
import {
  existsSync,
  statSync,
  statfsSync,
  mkdirSync,
  readdirSync,
  writeFileSync,
  rmSync,
  readFileSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { Store } from "../desktop/store";
import { capture } from "../desktop/backupData";
import { encode, decode, read, digest } from "../desktop/backupCodec";
import { apply } from "../desktop/restore";
import {
  groups,
  type RemoteInfo,
  type RemoteOp,
  type Options,
} from "../shared/backup";
import { checkDb } from "../desktop/backupFormat";
const home = (path: string) => join(dirname(path), "backups");
function put(dir: string, b: Buffer, auto = false) {
  const id = (auto ? "daily-" : "") + randomUUID();
  writeFileSync(join(dir, id + ".dbmbak"), b, {
    flag: "wx",
    mode: 0o600,
    flush: true,
  });
}
function files(dir: string) {
  return readdirSync(dir)
    .filter((f) => /^(daily-)?[a-f0-9-]{36}\.dbmbak$/.test(f))
    .map((f) => {
      const s = statSync(join(dir, f));
      return { id: f.slice(0, -7), size: s.size, at: s.mtimeMs };
    })
    .sort((a, b) => b.at - a.at);
}
export function daily(path: string, store: Store) {
  const dir = home(path);
  if (!existsSync(join(dir, "enabled"))) return;
  const old = files(dir).filter((m) => m.id.startsWith("daily-"));
  if (old.length && Date.now() - old[0].at < 86400000) return;
  checkDb(store.database);
  put(dir, encode(capture(store.database, groups, 1)), true);
  for (const m of old.slice(9)) rmSync(join(dir, m.id + ".dbmbak"));
}
export function serverBackup(
  path: string,
  t: { action: RemoteOp; id: string; data?: string; ticket?: string },
) {
  if (!existsSync(path)) throw Error("Нет базы");
  const dir = home(path),
    marker = join(dir, "enabled");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const store = new Store(path);
  try {
    const db = store.database;
    checkDb(db);
    const info: RemoteInfo & { data?: string } = {
      auto: false,
      files: [],
      free: 0,
    };
    if (t.action === "enable" && !existsSync(marker))
      writeFileSync(marker, "1", { flag: "wx" });
    if (t.action === "disable") rmSync(marker, { force: true });
    if (t.action === "create") put(dir, encode(capture(db, groups, 1)));
    if (["preview", "restore", "upload", "download"].includes(t.action)) {
      if (!t.data && !files(dir).some((x) => x.id === t.id))
        throw Error("Нет файла");
      const b = t.data
        ? Buffer.from(t.data, "base64")
        : read(join(dir, t.id + ".dbmbak"));
      const a = decode(b);
      if (
        a.tokens ||
        a.rows.projects.length !== 1 ||
        a.rows.bots.length !== 1 ||
        a.rows.bots[0].id !== store.credentials.find(1)?.id
      )
        throw Error("Нужен архив этого бота.");
      if (t.action === "upload") put(dir, b);
      else if (t.action === "download") info.data = b.toString("base64");
      else {
        const before = capture(db, groups, 1);
        const ticket = digest(
          Buffer.from(JSON.stringify([b.subarray(0, 32), before.rows])),
        ).toString("hex");
        const opts: Options = {
          groups,
          project: Number(a.rows.projects[0].id),
          mode: "replace",
          conflict: "take",
          name: "",
        };
        if (t.action === "restore") {
          if (ticket !== t.ticket) throw Error("Повторите просмотр.");
          put(dir, encode(before));
          apply(db, a, opts, true);
        } else {
          info.preview = apply(db, a, opts);
          info.preview.ticket = ticket;
        }
      }
    }
    const fs = statfsSync(dir);
    info.free = fs.bavail * fs.bsize;
    info.files = files(dir);
    info.auto = existsSync(marker);
    return info;
  } finally {
    store.close();
  }
}
export function cli(instance: string) {
  if (!/^[a-z][a-z0-9-]{0,23}$/.test(instance)) throw Error("Неверное имя");
  const task = JSON.parse(readFileSync(0, "utf8"));
  if (task.action === "handoff") {
    const path = "/var/lib/dbm-" + instance + "/project.sqlite";
    if (!existsSync(path)) throw Error("Нет базы");
    const db = new Store(path);
    try {
      mkdirSync(home(path), { recursive: true, mode: 0o700 });
      const result = serveTransfer(
        db.database,
        task.transfer as Transfer,
        (b) => put(home(path), b),
      );
      process.stdout.write(JSON.stringify(result));
    } finally {
      db.close();
    }
    return;
  }
  process.stdout.write(
    JSON.stringify(
      serverBackup("/var/lib/dbm-" + instance + "/project.sqlite", task),
    ),
  );
}
