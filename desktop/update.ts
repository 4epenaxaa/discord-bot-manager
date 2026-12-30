import { createHash, verify } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { publicKey } from "./updateKey";

export async function checkUpdate(
  file: string,
  signature: string,
  current: string,
  key = publicKey,
) {
  if ((await stat(signature)).size > 1024) throw Error("signature");
  const { version, proof } = JSON.parse(await readFile(signature, "utf8"));
  if (
    typeof version !== "string" ||
    !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(version)
  )
    throw Error("version");
  const hash = createHash("sha256");
  for await (const part of createReadStream(file)) hash.update(part);
  if (
    !verify(
      null,
      Buffer.from("DBM-win-x64:" + version + ":" + hash.digest("hex")),
      key,
      Buffer.from(proof, "base64"),
    )
  )
    throw Error("signature");
  return version.localeCompare(current, "en", { numeric: true }) > 0
    ? version
    : null;
}
