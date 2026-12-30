import { asOwner, nodePath, quote } from "./runtime";
import { normalize, viaSSH } from "./vps";
import type { Request, RemoteInfo } from "../shared/backup";
import type { Center } from "./backupCenter";
import { read, encode, decode } from "./backupCodec";
export async function exchange(
  center: Center,
  t: Extract<Request, { op: "remote" }>,
  auto?: { target: string; archive: import("./backupFormat").Archive },
) {
  const saved = await center.store.vps.handle({
    type: "read",
    project: t.project,
  });
  if (!saved.host) throw Error("Сначала настройте личный VPS.");
  const host = normalize(saved.host),
    n = host.instance;
  let data: string | undefined;
  if (t.action === "upload") {
    if (auto && JSON.stringify(saved.host) !== auto.target)
      throw Error("Адрес VPS изменился. Укажите его заново.");
    const a = auto?.archive ?? decode(read(center.get(t.id).file), t.password);
    if (
      a.tokens ||
      a.rows.projects.length !== 1 ||
      a.rows.bots[0]?.id !== center.store.credentials.find(t.project)?.id
    )
      throw Error("Выберите копию одного соответствующего бота без токенов.");
    data = encode(a).toString("base64");
  }
  const guard =
    t.action === "restore" || t.action === "preview"
      ? 'test "$(systemctl show -p ActiveState --value dbm@' +
        n +
        '.service)" = inactive || exit 1; '
      : "";
  const cmd =
    guard +
    "exec /usr/sbin/runuser -u dbm-" +
    n +
    " -- " +
    nodePath +
    " /opt/dbm-" +
    n +
    "/current/manager.cjs backup " +
    n;
  const job = asOwner(
    host,
    t.login,
    "/usr/bin/flock -n /run/dbm-deploy-" + n + ".lock /bin/sh -c " + quote(cmd),
    JSON.stringify({ action: t.action, id: t.id, ticket: t.ticket, data }),
  );
  const result: RemoteInfo & { data?: string } = JSON.parse(
    await viaSSH(host, job.command, job.input, undefined, t.login),
  );
  if (t.action === "download" && result.data) {
    center.put(Buffer.from(result.data, "base64"), "import", "С VPS · " + n);
    delete result.data;
  }
  return result;
}
