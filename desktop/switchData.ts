import type { Store } from "./store";
import type { Remote } from "../shared/vps";
import {
  baseline,
  replaceData,
  signature,
  snapshot,
  unpack,
  type Receipt,
  type Transfer,
} from "./handoff";
import { encode } from "./backupCodec";

export function pendingPush(
  db: Store["database"],
  project: number,
  bot: string,
) {
  db.exec(
    "CREATE TABLE IF NOT EXISTS sync_pending(project INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,bot TEXT)",
  );
  return !!db
    .prepare("SELECT 1 FROM sync_pending WHERE project=? AND bot=?")
    .get(project, bot);
}
export async function switchData(
  store: Store,
  project: number,
  direction: "push" | "pull",
  accept: string | undefined,
  backup: (data: Buffer) => void,
  send: (transfer: Transfer) => Promise<Remote & { receipt?: Receipt }>,
): Promise<Remote> {
  const db = store.database,
    bot = store.credentials.find(project)?.id;
  if (!bot) throw Error("Для переноса нужен подключённый бот.");
  const base = baseline(db, project, bot);
  const local = snapshot(db, project, bot);
  const hash = signature(local);
  const transfer: Transfer = { direction, bot, base, accept, source: hash };
  if (direction === "push") transfer.data = encode(local).toString("base64");
  pendingPush(db, project, bot);
  const wasReserved = store.vps.reserved(project);
  store.vps.reserve(project);
  if (direction === "push")
    db.prepare("INSERT OR REPLACE INTO sync_pending VALUES(?,?)").run(
      project,
      bot,
    );
  const clear = () =>
    db.prepare("DELETE FROM sync_pending WHERE project=?").run(project);
  const { receipt, ...remote } = await send(transfer);
  if (!receipt || remote.bot !== bot || !/^[a-f0-9]{64}$/.test(receipt.hash))
    throw Error("Нет подтверждения переноса. Проверьте службу и версию VPS.");
  if (direction === "pull") {
    if (remote.state !== "inactive" || !receipt.data)
      throw Error("Не удалось получить данные остановленного бота.");
    const incoming = unpack(receipt.data, bot);
    if (signature(incoming) !== receipt.hash)
      throw Error("Получен неполный снимок.");
    if (hash !== receipt.hash) {
      if (hash !== base && accept !== hash)
        return {
          ...remote,
          syncConflict: { direction, pc: hash, vps: receipt.hash },
        };
      replaceData(db, project, bot, incoming, hash, backup);
    }
    baseline(db, project, bot, receipt.hash);
    store.vps.release(project);
  } else {
    if (receipt.conflict && remote.state === "inactive") {
      clear();
      if (!wasReserved) store.vps.release(project);
      return {
        ...remote,
        syncConflict: { direction, pc: hash, vps: receipt.hash },
      };
    }
    if (hash !== receipt.hash || remote.state !== "active")
      throw Error("VPS не подтвердил запуск с переданными данными.");
    baseline(db, project, bot, hash);
  }
  clear();
  return { ...remote, synced: direction };
}
