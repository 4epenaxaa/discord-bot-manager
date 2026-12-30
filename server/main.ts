import { openPanel } from "./panel";
import { checkAudio } from "./checkAudio";
import { DatabaseSync } from "node:sqlite";
import {
  existsSync,
  readFileSync,
  statSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { daily, cli } from "./backup";
import { Store } from "../desktop/store";
import { Bots } from "../desktop/bots";
import { exportProject } from "./export";

export function failureCode(error: unknown) {
  const e = error as Error & { code?: string };
  const msg = e?.message ?? "";
  if (/отклонил токен|формат токена/.test(msg)) return "token";
  if (/отвяжите/.test(msg)) return "identity";
  if (/ограничил частоту/.test(msg)) return "rate";
  if (/Discord недоступен/.test(msg)) return "network";
  if (/подключения/.test(msg)) return "gateway";
  if (/discord-token/.test(msg)) return "credentials";
  if (/online/.test(msg)) return "heartbeat";
  if (e?.code === "EACCES") return "permissions";
  if (/sqlite/i.test(e?.code ?? "")) return "sqlite";
  if (/базы проекта|серверный экспорт|project.sqlite/.test(msg))
    return "database";
  return "unknown";
}
export async function serve(
  path: string,
  token: string,
  signal: AbortSignal,
  create?: ConstructorParameters<typeof Bots>[2],
  request = fetch,
) {
  if (!statSync(path).isFile()) throw Error("Нет базы проекта");
  const store = new Store(path);
  const bots = new Bots(
    store.credentials,
    async (op, value) => {
      if (op === "seal") return "systemd:discord-token";
      if (value !== "systemd:discord-token")
        throw Error("Неверная ссылка на токен");
      return token;
    },
    create,
    request,
  );
  const project = 1;
  let closePanel: (() => void) | undefined;
  const heartbeat = process.env.RUNTIME_DIRECTORY
    ? join(process.env.RUNTIME_DIRECTORY, "online")
    : undefined;
  try {
    if (
      store.credentials.secret(project) !== "systemd:discord-token" ||
      store.execute({ type: "read" }).projects.length !== 1
    )
      throw Error("Нужен серверный экспорт");
    const dir = process.env.CREDENTIALS_DIRECTORY;
    if (dir && existsSync(join(dir, "dbm-feeds")))
      store.credentials.feeds.useServiceCredentials(
        readFileSync(join(dir, "dbm-feeds"), "utf8"),
      );
    await bots.execute({ type: "bind", project, token });
    if (signal.aborted) return;
    await bots.execute({ type: "start", project });
    if (process.env.RUNTIME_DIRECTORY) {
      closePanel = await openPanel(
        join(process.env.RUNTIME_DIRECTORY, "panel.sock"),
        store.credentials.find(project)!.id,
        (cmd) => bots.execute(cmd),
      );
    }
    let lastDaily = 0;
    let online = false;
    const deadline = Date.now() + 90000;
    while (!signal.aborted) {
      if (Date.now() - lastDaily > 60000) {
        lastDaily = Date.now();
        try {
          daily(path, store);
        } catch {
          console.error("Ошибка резервного копирования");
        }
      }
      const phase = bots.phase(project);
      if (phase === "failed" || (!online && Date.now() > deadline))
        throw Error("Ошибка подключения");
      if (heartbeat) {
        if (phase === "online") writeFileSync(heartbeat, "1");
        else rmSync(heartbeat, { force: true });
      }
      if (phase === "online" && !online) {
        console.log("Бот подключён");
        online = true;
      }
      await delay(1000, undefined, { signal }).catch((error) => {
        if (!signal.aborted) throw error;
      });
    }
  } finally {
    try {
      closePanel?.();
      await bots.execute({ type: "stop", project });
    } finally {
      store.close();
    }
  }
}

async function main(args: string[]) {
  const [command, path, id, target] = args;
  if (command === "backup" && args.length === 2) return cli(path);
  if (command === "check-audio" && args.length === 1) {
    try {
      console.log(
        "FFmpeg и Opus работают. Пакетов за 2 секунды — " +
          (await checkAudio()),
      );
    } catch {
      console.error(
        "Проверка аудио не пройдена. Проверьте FFmpeg и зависимости Opus.",
      );
      process.exitCode = 1;
    }
    return;
  }
  if (command === "list" && args.length === 2) {
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      console.table(
        db
          .prepare(
            "SELECT p.id,p.name,b.name AS bot FROM projects p JOIN bots b ON b.project=p.id",
          )
          .all(),
      );
    } finally {
      db.close();
    }
    return;
  }
  if (command === "export" && args.length === 4) {
    exportProject(path, Number(id), target);
    console.log("Проект экспортирован без токена.");
    return;
  }
  if (
    command === "run" &&
    args.length === 2 &&
    process.env.CREDENTIALS_DIRECTORY
  ) {
    const controller = new AbortController();
    for (const event of ["SIGINT", "SIGTERM"])
      process.once(event, () => controller.abort());
    const token = readFileSync(
      join(process.env.CREDENTIALS_DIRECTORY, "discord-token"),
      "utf8",
    ).trim();
    await serve(path, token, controller.signal);
    return;
  }
  console.log(
    "node manager.cjs check-audio\nnode manager.cjs list <manager.sqlite>\nnode manager.cjs export <manager.sqlite> <project-id> <output.sqlite>\nnode manager.cjs run <output.sqlite> (systemd)",
  );
  if (command !== "--help") process.exitCode = 2;
}
if (require.main === module)
  main(process.argv.slice(2)).catch((error) => {
    console.error(
      "Операция не выполнена. Проверьте путь, экспорт проекта, права файла, соответствие токена и доступ к Discord.",
    );
    console.error("DBM_FAILURE " + failureCode(error));
    process.exitCode = 1;
  });
