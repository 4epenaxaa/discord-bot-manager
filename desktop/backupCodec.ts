import {
  createHash,
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { openSync, fstatSync, readSync, closeSync } from "node:fs";
import { selection } from "../shared/backup";
import { limit, tables, type Archive } from "./backupFormat";
export const digest = (data: Buffer) =>
  createHash("sha256").update(data).digest();
const key = (password: string, salt: Buffer) =>
  scryptSync(password, salt, 32, { N: 32768, maxmem: 64 * 1024 * 1024 });
const maxArchive = limit + 1024 * 1024;
function checkSecrets(a: Archive, encrypted: boolean) {
  const ids = new Set(a.rows.bots.map((row) => row.id));
  if (
    a.rows.bots.some((row) => Object.hasOwn(row, "secret")) ||
    (a.tokens !== undefined &&
      (!encrypted ||
        !a.tokens ||
        typeof a.tokens !== "object" ||
        Array.isArray(a.tokens) ||
        Object.entries(a.tokens).some(
          ([id, value]) =>
            !ids.has(id) || typeof value !== "string" || !value.trim(),
        )))
  )
    throw Error("Проверьте данные доступа в копии.");
}
export function encode(a: Archive, password = "") {
  if (
    typeof password !== "string" ||
    ((a.tokens || password) && password.trim().length < 8)
  )
    throw Error("Для защиты архива нужен пароль от 8 символов.");
  checkSecrets(a, !!password);
  const raw = Buffer.from(
    JSON.stringify(a, (_, v) =>
      v instanceof Uint8Array
        ? { binary: Buffer.from(v).toString("base64") }
        : v,
    ),
  );
  let body: Buffer;
  try {
    if (raw.length > limit)
      throw Error("Больше 256 МБ. Выберите меньше разделов.");
    body = gzipSync(raw);
  } finally {
    raw.fill(0);
  }
  const header = Buffer.concat([
    Buffer.from(password ? "DBM1E" : "DBM1P"),
    randomBytes(28),
  ]);
  if (password) {
    const c = createCipheriv(
      "aes-256-gcm",
      key(password, header.subarray(5, 21)),
      header.subarray(21),
    );
    c.setAAD(header);
    const compressed = body;
    try {
      body = Buffer.concat([c.update(compressed), c.final(), c.getAuthTag()]);
    } finally {
      compressed.fill(0);
    }
  }
  const data = Buffer.concat([header, body]);
  return Buffer.concat([digest(data), data]);
}
export function read(path: string) {
  const fd = openSync(path, "r");
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > maxArchive)
      throw Error("Выберите обычный файл до 257 МБ.");
    const bytes = Buffer.alloc(info.size);
    for (let pos = 0; pos < bytes.length; ) {
      const n = readSync(fd, bytes, pos, bytes.length - pos, null);
      if (!n) throw Error("Файл изменился во время чтения.");
      pos += n;
    }
    return bytes;
  } finally {
    closeSync(fd);
  }
}
export function locked(b: Buffer) {
  if (
    b.length > maxArchive ||
    b.length < (b[36] === 69 ? 101 : 85) ||
    !digest(b.subarray(32)).equals(b.subarray(0, 32)) ||
    !/^DBM1[EP]$/.test(b.toString("utf8", 32, 37))
  )
    throw Error("Повреждённый или несовместимый архив.");
  return b[36] === 69;
}
export function decode(b: Buffer, password = ""): Archive {
  const encrypted = locked(b);
  let body: Buffer = b.subarray(65);
  if (encrypted) {
    const d = createDecipheriv(
      "aes-256-gcm",
      key(password, b.subarray(37, 53)),
      b.subarray(53, 65),
    );
    d.setAAD(b.subarray(32, 65));
    d.setAuthTag(body.subarray(-16));
    try {
      body = Buffer.concat([d.update(body.subarray(0, -16)), d.final()]);
    } catch {
      throw Error("Неверный пароль или повреждён архив.");
    }
  }
  let a: Archive;
  let raw: Buffer | undefined;
  try {
    raw = gunzipSync(body, { maxOutputLength: limit });
    a = JSON.parse(raw.toString(), (_, v) =>
      typeof v?.binary === "string" ? Buffer.from(v.binary, "base64") : v,
    );
  } catch {
    throw Error("Не удалось прочитать содержимое архива.");
  } finally {
    raw?.fill(0);
    if (encrypted) body.fill(0);
  }
  if (
    !a ||
    !a.rows ||
    typeof a.rows !== "object" ||
    a.format !== 1 ||
    typeof a.all !== "boolean" ||
    typeof a.version !== "string" ||
    !Number.isFinite(a.at) ||
    (a.tokens && !encrypted) ||
    Object.keys(a.rows).some((t) => !Object.hasOwn(tables, t)) ||
    Object.keys(tables).some(
      (t) =>
        !Array.isArray(a.rows[t]) ||
        a.rows[t].some(
          (row) => !row || typeof row !== "object" || Array.isArray(row),
        ),
    )
  )
    throw Error("Неподдерживаемый формат копии.");
  checkSecrets(a, encrypted);
  selection(a.groups);
  const ids = new Set(a.rows.projects.map((p) => p.id));
  if (
    ids.size !== a.rows.projects.length ||
    a.rows.projects.some(
      (p) =>
        !Number.isSafeInteger(p.id) ||
        Number(p.id) <= 0 ||
        typeof p.name !== "string",
    ) ||
    a.rows.bots.some((r) => "secret" in r || typeof r.id !== "string")
  )
    throw Error("Ошибка структуры профилей.");
  for (const [table, rows] of Object.entries(a.rows)) {
    if (
      ["preferences", "projects", "twitch_settings", "post_media"].includes(
        table,
      )
    )
      continue;
    if (rows.some((r) => !ids.has(r.project)))
      throw Error("Некорректная связь с профилем.");
  }
  return a;
}
