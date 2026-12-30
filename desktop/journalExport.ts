import type { Row, Filter } from "../shared/journal";
import { open, unlink } from "node:fs/promises";
const columns: (keyof Row)[] = [
  "seq",
  "created",
  "category",
  "kind",
  "actor",
  "participant",
  "target",
  "authorName",
  "channel",
  "role",
  "event",
  "detail",
  "before",
  "after",
  "file",
  "size",
];
export function cell(value: unknown) {
  const s = String(value ?? "");
  return (
    '"' +
    (/^[\s\u0000-\u001f]*[=+@-]|^\d{15,}/.test(s) ? "'" : "") +
    s.replaceAll('"', '""') +
    '"'
  );
}
export function csv(row: Row) {
  return columns
    .map((k) =>
      cell(k === "created" ? new Date(row.created).toISOString() : row[k]),
    )
    .join(";");
}
export async function saveNew(
  path: string,
  write: (
    append: (chunk: string | Uint8Array) => Promise<void>,
  ) => Promise<void>,
) {
  const file = await open(path, "wx", 0o600);
  try {
    await write(async (chunk) => file.writeFile(chunk));
    await file.close();
  } catch (e) {
    await file.close().catch(() => {});
    await unlink(path).catch(() => {});
    throw e;
  }
}
export async function exportRows(
  format: "json" | "csv",
  filter: Filter,
  read: (f: Filter) => Promise<Row[]>,
  append: (s: string) => Promise<void>,
) {
  const json = format === "json";
  await append(json ? "[" : "\ufeff" + columns.join(";") + "\r\n");
  let before: number | undefined,
    count = 0;
  while (true) {
    const batch = await read({ ...filter, before });
    if (!batch.length) break;
    const data = batch
      .map((row) => (json ? JSON.stringify(row) : csv(row)))
      .join(json ? ",\n" : "\r\n");
    await append(json ? (count ? ",\n" : "") + data : data + "\r\n");
    count += batch.length;
    const next = batch.at(-1)!.seq;
    if (before !== undefined && next >= before)
      throw Error("Нарушена последовательность выгрузки");
    before = next;
  }
  if (json) await append("]");
  return count;
}
