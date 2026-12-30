import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  renameSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { version, type Options } from "../shared/backup";
import { checkDb, type Archive } from "./backupFormat";
import { encode } from "./backupCodec";
import { capture } from "./backupData";
import { apply } from "./restore";
import { Store } from "./store";
export function inspectFile(path: string) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    checkDb(db);
  } finally {
    db.close();
  }
}
export function boot(path: string) {
  const dir = join(dirname(path), "backups"),
    marker = join(dir, "schema");
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (existsSync(path)) {
      // SQLite must be able to roll back a hot journal before the first read.
      const db = new DatabaseSync(path);
      try {
        checkDb(db);
        if (
          db
            .prepare("SELECT name FROM sqlite_master WHERE name='projects'")
            .get() &&
          (!existsSync(marker) || readFileSync(marker, "utf8") !== version)
        ) {
          const b = encode(capture(db));
          writeFileSync(join(dir, "upgrade-" + randomUUID() + ".dbmbak"), b, {
            flag: "wx",
            mode: 0o600,
            flush: true,
          });
        }
      } finally {
        db.close();
      }
    }
    const store = new Store(path);
    try {
      writeFileSync(marker, version);
    } catch {}
    return { store, problem: "" };
  } catch (e) {
    return { store: new Store(":memory:"), problem: (e as Error).message };
  }
}
export function recover(
  path: string,
  a: Archive,
  o: Options,
  secrets: Map<string, string>,
) {
  const tmp = path + "." + randomUUID(),
    dest = tmp + ".damaged";
  const store = new Store(tmp);
  try {
    apply(store.database, a, o, true, secrets);
  } finally {
    store.close();
  }
  inspectFile(tmp);
  const moved: string[] = [];
  try {
    for (const suffix of ["", "-wal", "-shm", "-journal"])
      if (existsSync(path + suffix)) {
        renameSync(path + suffix, dest + suffix);
        moved.push(suffix);
      }
    renameSync(tmp, path);
  } catch (e) {
    for (const suffix of moved.reverse())
      renameSync(dest + suffix, path + suffix);
    throw e;
  }
  return dest;
}
