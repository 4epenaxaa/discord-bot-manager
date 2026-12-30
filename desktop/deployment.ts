import type { Transfer, Receipt } from "./handoff";
import { asOwner, nodePath, quote } from "./runtime";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { exportProject } from "../server/export";
import { operations, type Remote, type Task } from "../shared/vps";
import { normalize, viaSSH } from "./vps";

const errors: Record<string, string> = {
  sync: "Перенос прерван. Проверьте свободное место и обновите службу VPS до версии 0.28.3 или новее. Затем повторите переключение.",
  changed: "Экземпляр изменился. Проверьте службу заново.",
  grants: "Сначала отзовите доступ всех участников в разделе «Доступ к VPS».",
  layout:
    "Не удалось подтвердить структуру установки DBM. Проверьте файлы службы на VPS.",
  account: "Нужна существующая обычная учётная запись Linux с UID от 1000.",
  exists: "Экземпляр уже существует. Проверьте службу или выберите другое имя.",
  missing: "Служба бота не найдена. Для новой установки укажите свободное имя.",
  runtime: "Проверьте systemd, Node.js и npm в /usr/bin.",
  dependencies:
    "Не удалось подготовить сборку. Проверьте версию Node.js, npm и доступ VPS к реестру npm.",
  previous: "Предыдущая версия отсутствует.",
  health:
    "Служба не подтвердила подключение к Discord. Проверьте журнал systemd.",
  token: "Discord отклонил токен на VPS. Проверьте, не был ли он заменён.",
  identity: "Сохранённый токен относится к другому боту.",
  network:
    "VPS не смог соединиться с Discord. Проверьте DNS и исходящие HTTPS-соединения сервера.",
  blocked:
    "API Discord не вернул адрес шлюза на запрос с VPS. Проверьте доступность Discord у хостинга.",
  rate: "Discord временно ограничил запросы с этого VPS. Повторите запуск позже.",
  sqlite:
    "Ошибка SQLite на VPS. Проверьте доступ к файлу базы и свободное место.",
  database:
    "Служба не открыла базу проекта. Проверьте /var/lib/dbm-<имя>/project.sqlite.",
  permissions:
    "Службе не хватает прав на файлы или рабочую папку. Проверьте владельца данных.",
  credentials:
    "systemd не смог передать токен службе. Проверьте LoadCredential.",
  module:
    "Не загружена библиотека бота. Нажмите «Проверить службу», затем «Обновить».",
  executable:
    "systemd не смог запустить Node.js. Проверьте путь ExecStart и права запуска.",
  gateway:
    "Бот не подключился к шлюзу Discord. Проверьте доступ к gateway.discord.gg по WebSocket.",
  intents:
    "Discord отклонил запрошенные события. Проверьте привилегированные Intents в Developer Portal.",
  heartbeat:
    "Не удалось записать признак подключения в RuntimeDirectory. Проверьте права службы.",
  legacy:
    "Старая сборка не сообщила причину сбоя. Нажмите «Проверить службу» → «Обновить» → «Запустить». База сохранится.",
  newer:
    "Версия бота на VPS новее. Обновите приложение или выберите откат версии.",
  restored:
    "Произошла ошибка запуска. Выбрана предыдущая сборка. Проверьте состояние службы.",
  operation: "Операция прервана. Проверьте журнал systemd и состояние службы.",
};
export function parseRemote(output: string): Remote {
  let result;
  try {
    result = JSON.parse(output.trim().split("\n").at(-1)!);
  } catch {
    throw Error("Некорректный ответ VPS.");
  }
  if (result?.error)
    throw Error(
      Object.hasOwn(errors, result.error)
        ? errors[result.error]
        : errors.operation,
    );
  if (
    !result ||
    !["owner", "admin", "operator", "observer"].includes(result.role) ||
    typeof result.state !== "string" ||
    typeof result.discord !== "boolean"
  )
    throw Error("Не удалось определить состояние службы.");
  if (result.issue)
    result.issue =
      result.issue !== "health" && Object.hasOwn(errors, result.issue)
        ? errors[result.issue]
        : undefined;
  return result;
}

export async function deploy(
  task: Task,
  project: number,
  path: string,
  getSecret: () => Promise<string>,
  send = viaSSH,
  dir = join(__dirname, "../server-bundle"),
  transfer?: Transfer,
): Promise<Remote & { receipt?: Receipt }> {
  const host = normalize(task.host),
    name = host.instance,
    action = task.action;
  if (!Object.hasOwn(operations, action) || typeof task.delegated !== "boolean")
    throw Error("Неизвестная операция VPS");
  if (task.delegated) {
    if (!["start", "stop", "restart", "status"].includes(action))
      throw Error("Действие доступно владельцу.");
    const client = `const s=require("node:net").connect("/run/dbm-access-${name}-"+process.getuid()+".sock",()=>s.write("${action}\\n"));s.setTimeout(55000,()=>process.exit(1));s.on("error",()=>process.exit(1));s.pipe(process.stdout);`;
    return parseRemote(
      await send(
        host,
        nodePath + " -e " + quote(client),
        "{}",
        undefined,
        task.login,
      ),
    );
  }
  const files: Record<string, string> = {};
  const payload: Record<string, unknown> = { action, name };
  if (transfer) payload.transfer = transfer;
  if (action === "update" && task.expectedBot)
    payload.expectedBot = task.expectedBot;
  if (action === "uninstall") {
    if (
      !task.expectedBot ||
      !/^\d{16,22}$/.test(task.expectedBot) ||
      task.confirmation !== name
    )
      throw Error("Для удаления введите имя экземпляра.");
    payload.expectedBot = task.expectedBot;
    payload.confirmation = task.confirmation;
  }
  if (action === "access") {
    if (
      !task.user ||
      !/^[a-z_][a-z0-9_-]{0,31}$/.test(task.user) ||
      !["admin", "operator", "observer", "revoke"].includes(task.role ?? "")
    )
      throw Error("Проверьте логин Linux и роль.");
    payload.user = task.user;
    payload.role = task.role;
  }
  const source = await readFile(join(dir, "deploy.cjs"), "utf8");
  if (action === "install" || action === "update") {
    for (const file of [
      "manager.cjs",
      "LICENSE",
      "THIRD_PARTY_NOTICES.md",
      "THIRD_PARTY_LICENSES.txt",
      "package.json",
      "package-lock.json",
      "control.cjs",
    ])
      files[file] = await readFile(join(dir, file), "utf8");
    payload.files = files;
  }
  if (action === "install") {
    const temp = await mkdtemp(join(tmpdir(), "dbm-export-"));
    try {
      const dest = join(temp, "project.sqlite");
      exportProject(path, project, dest);
      const { DatabaseSync } = await import("node:sqlite");
      const db = new DatabaseSync(dest, { readOnly: true });
      try {
        payload.bot = db
          .prepare("SELECT id FROM bots WHERE project=1")
          .get()?.id;
      } finally {
        db.close();
      }
      payload.database = await readFile(dest, "base64");
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
    payload.token = await getSecret();
  }
  const command =
    "/usr/bin/flock -n /run/dbm-deploy-" +
    name +
    ".lock " +
    nodePath +
    " -e " +
    quote(source) +
    " dbm-owner" +
    (transfer ? " dbm-sync" : "");
  const owner = asOwner(host, task.login, command, JSON.stringify(payload));
  return parseRemote(
    await send(host, owner.command, owner.input, undefined, task.login),
  );
}
