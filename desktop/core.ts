import { policy, eligible } from "./github";
import { version as bundledVersion } from "../shared/backup";
import { dirname, join } from "node:path";
import { writeFile } from "node:fs/promises";
import { baseline, signature, snapshot } from "./handoff";
import { switchData, pendingPush } from "./switchData";
import { Panels } from "./panel";
import type { Command } from "../shared/bot";
import type { VpsRequest } from "../shared/vps";
import { checkAudio } from "../server/checkAudio";
import { Center } from "./backupCenter";
import { prepare } from "./runtime";
import { deploy } from "./deployment";
import { Bots } from "./bots";
const port = process.parentPort;
import { boot } from "./recovery";
const { store, problem } = boot(process.argv[2]);
let next = 0;
const waiting = new Map<number, (value: string) => void>();
const vault = (op: "seal" | "open", value: string): Promise<string> =>
  new Promise((resolve, reject) => {
    const vaultId = ++next;
    waiting.set(vaultId, (result) =>
      result
        ? resolve(result)
        : reject(
            Error(
              "Хранилище Windows недоступно. Проверьте профиль пользователя.",
            ),
          ),
    );
    port.postMessage({ vaultId, op, value });
  });
store.credentials.feeds.twitch.openBrowser = (twitchUrl) =>
  port.postMessage({ twitchUrl });
const panels = new Panels();
const bots = new Bots(store.credentials, vault);
const center = new Center(process.argv[2], store, vault, (id) => {
  store.vps.assertIdle(id);
  if (store.vps.reserved(id)) throw Error("Сначала остановите бота на VPS.");
  bots.assertStopped(id);
  bots.releaseProject(id);
});
center.problem = problem;
if (!problem) center.tick("start");
setInterval(() => {
  if (!problem && !active && !shuttingDown) center.tick("timer");
}, 30000).unref();
let active = 0,
  exclusive = false;
let shuttingDown = false;
bots.recovery = {
  delays: [5000, 15000, 45000],
  notify: (project, id) => port.postMessage({ localBot: { project, id } }),
  allowed: (project) => {
    if (shuttingDown || problem || exclusive || store.vps.reserved(project))
      return false;
    store.vps.assertIdle(project);
    return true;
  },
};
async function operate(project: number, task: import("../shared/vps").Task) {
  const vps = store.vps;
  const localBot = store.credentials.find(project)?.id;
  const localSource = !vps.reserved(project);
  if (
    task.delegated &&
    localBot &&
    ["start", "stop", "restart"].includes(task.action)
  )
    throw Error("Для переключения этого бота войдите как владелец VPS.");
  const starts = ["start", "restart", "install", "update", "rollback"].includes(
    task.action,
  );
  if (starts) {
    if (task.action === "install" && !store.credentials.secret(project))
      throw Error("Сначала подключите бота к проекту.");
    if (task.action === "install" && !task.delegated) {
      const state = await prepare(task.host, task.login);
      if (state === "installed") {
        const current = await deploy(
          { ...task, action: "status" },
          project,
          process.argv[2],
          async () => {
            throw Error("Токен не нужен");
          },
        );
        if (current.bot !== store.credentials.find(project)?.id)
          return { ...current, conflict: true };
        if (current.state === "active" && current.discord) {
          await bots.execute({ type: "stop", project });
          vps.reserve(project);
          return current;
        }
        task = {
          ...task,
          action: current.state === "active" ? "restart" : "start",
        };
      }
      await bots.execute({ type: "stop", project });
    }
    if (
      localSource &&
      !task.delegated &&
      localBot &&
      ["start", "restart"].includes(task.action) &&
      bots.phase(project) !== "offline"
    )
      await bots.execute({ type: "stop", project });
    bots.assertStopped(project);
  }
  if (!task.delegated && localBot) {
    const pull = task.action === "stop";
    const push =
      ["start", "restart"].includes(task.action) &&
      (localSource ||
        !!task.acceptSnapshot ||
        pendingPush(store.database, project, localBot));
    if (pull || push) {
      bots.assertStopped(project);
      panels.close(project);
      const result = await switchData(
        store,
        project,
        pull ? "pull" : "push",
        task.acceptSnapshot,
        (b) => center.put(b, "safety", "Перед переносом с VPS"),
        (transfer) =>
          deploy(
            { ...task, action: pull ? "stop" : "start" },
            project,
            process.argv[2],
            async () => {
              throw Error("Токен не нужен");
            },
            undefined,
            undefined,
            transfer,
          ),
      );
      if (result.synced === "pull") bots.releaseProject(project);
      return result;
    }
  }
  if (
    starts &&
    !task.delegated &&
    !["update", "rollback"].includes(task.action)
  )
    vps.reserve(project);
  const initialHash =
    task.action === "install" && localBot
      ? signature(snapshot(store.database, project, localBot))
      : undefined;
  const remote = await deploy(task, project, process.argv[2], async () => {
    const secret = store.credentials.secret(project);
    if (!secret) throw Error("Бот не подключён.");
    return vault("open", secret);
  });
  if (!task.delegated) {
    if (
      remote.bot &&
      store.credentials.find(project)?.id &&
      remote.bot !== store.credentials.find(project)?.id
    )
      return { ...remote, conflict: true };
    if (initialHash && localBot && remote.bot === localBot)
      baseline(store.database, project, localBot, initialHash);
    if (
      (task.action === "uninstall" && remote.state === "removed") ||
      (task.action === "stop" && !localBot && remote.state === "inactive")
    )
      vps.release(project);
    if (remote.state === "active" || remote.state === "activating") {
      vps.reserve(project);
      if (
        localBot &&
        remote.bot === localBot &&
        bots.phase(project) !== "offline"
      )
        await bots.execute({ type: "stop", project });
    }
  }
  return remote;
}
async function handleVps(request: VpsRequest) {
  const id = request.project;
  if (request.type === "disconnect") {
    panels.close(id);
    return { panel: false };
  }
  if (request.type === "operate" && request.useSession) {
    request = {
      ...request,
      useSaved: false,
      login: panels.sessionLogin(id, request.host),
    };
  }
  let login = request.type === "operate" ? request.login : undefined;
  const result = await store.vps.handle(
    request,
    (task) => {
      login = task.login;
      return operate(id, task);
    },
    vault,
  );
  if (
    request.type === "forgetPassword" ||
    request.type === "forget" ||
    request.type === "release"
  )
    panels.close(id);
  if (request.type === "operate") {
    const remote = result.remote;
    if (
      request.delegated ||
      remote?.conflict ||
      !store.vps.reserved(id) ||
      request.action === "uninstall"
    )
      panels.close(id);
    // A read-only probe must not replace the session used by in-flight commands.
    else if (
      !(request.action === "status" && request.useSession) &&
      result.host &&
      remote?.bot &&
      remote.role === "owner" &&
      remote.bot === store.credentials.find(id)?.id &&
      ["active", "activating"].includes(remote.state)
    )
      panels.connect(id, result.host, remote.bot, login);
  }
  return {
    ...result,
    hasPassword: store.vps.hasPassword(id),
    panel: panels.has(id),
  };
}
function resumePanel(project: number) {
  const profiles = store.vps;
  if (
    panels.has(project) ||
    !profiles.reserved(project) ||
    !profiles.hasPassword(project)
  )
    return;
  const bot = store.credentials.find(project)?.id;
  if (!bot) return;
  return panels.resume(project, async () => {
    const { host } = await profiles.handle({ type: "read", project });
    if (!host) throw Error("Проверьте профиль SSH.");
    let login: import("../shared/vps").Login | undefined;
    const { remote } = await profiles.handle(
      {
        type: "operate",
        project,
        host,
        action: "status",
        delegated: false,
        useSaved: true,
      },
      (task) => {
        login = task.login;
        return operate(project, task);
      },
      vault,
    );
    if (
      !login ||
      remote?.role !== "owner" ||
      remote.conflict ||
      remote.bot !== bot
    )
      throw Error("Проверьте владельца и бота в разделе «Личный VPS».");
    if (!["active", "activating"].includes(remote.state))
      throw Error("Служба не запущена. Откройте «Личный VPS».");
    const root = dirname(process.argv[2]);
    if (
      remote.state === "active" &&
      eligible(remote.version, bundledVersion) &&
      (await policy(root)).vps &&
      profiles.reserved(project) &&
      store.credentials.find(project)?.id === bot
    ) {
      const marker = join(
        root,
        "auto-vps-" + project + "-" + bundledVersion + ".json",
      );
      const first = await writeFile(
        marker,
        JSON.stringify({ bot, from: remote.version }),
        { flag: "wx" },
      ).then(
        () => true,
        (e) => {
          if (e.code === "EEXIST") return false;
          throw e;
        },
      );
      if (first) {
        const result = await profiles.handle(
          {
            type: "operate",
            project,
            host,
            action: "update",
            delegated: false,
            login,
            expectedBot: bot,
          },
          (task) => operate(project, task),
          vault,
        );
        if (
          result.remote?.conflict ||
          result.remote?.bot !== bot ||
          result.remote?.version !== bundledVersion ||
          !["active", "activating"].includes(result.remote.state)
        )
          throw Error("Проверьте результат обновления в разделе «Личный VPS».");
      }
    }
    return { host, bot, login };
  });
}
async function handleCommand(command: Command) {
  const id = command.project;
  // Only an authenticated, read-only service probe can overlap panel requests.
  if (
    command.type !== "status" &&
    !(panels.has(id) && store.vps.reserved(id) && store.vps.checkingSession(id))
  )
    store.vps.assertIdle(id);
  if (!store.vps.reserved(id)) return bots.execute(command);
  try {
    if (command.type === "status") await resumePanel(id);
    return await panels.execute(command);
  } catch (err) {
    if (command.type !== "status") throw err;
    return {
      ...(await bots.execute(command)),
      remoteError: err instanceof Error ? err.message : "Проверьте SSH.",
      remoteConnected: false,
    };
  }
}
port.on("message", async ({ data }) => {
  if (data.recover) {
    bots.setLogLimit(data.logLimit);
    active++;
    try {
      for (const [project, id] of data.recover) {
        if (!(await bots.recover(project, id).catch(() => false)))
          port.postMessage({ localBot: { project } });
      }
    } finally {
      active--;
      port.postMessage({ recovered: true });
    }
    return;
  }
  if (data.shutdown) {
    if (shuttingDown) return;
    shuttingDown = true;
    // Give ongoing saves and handoffs time to commit before the final snapshot.
    const deadline = Date.now() + 25000;
    while (active && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 50));
    if (!problem && !active) await center.tick("exit");
    bots.closeMusic();
    port.postMessage({ stopped: true });
    return;
  }
  if (data.vaultId) {
    waiting.get(data.vaultId)?.(data.value);
    waiting.delete(data.vaultId);
    return;
  }
  const { id, action } = data;
  if (shuttingDown || exclusive || (active && action.type === "backup")) {
    port.postMessage({ id, error: "Дождитесь окончания операции." });
    return;
  }
  active++;
  exclusive = action.type === "backup";
  try {
    if (problem && action.type !== "backup")
      throw Error("База недоступна. Аварийное восстановление.");
    if (action.type === "audioCheck") {
      port.postMessage({ id, result: await checkAudio() });
      return;
    }
    if (action.type === "sessionLogs") {
      bots.setLogLimit(action.limit);
      port.postMessage({ id, result: true });
      return;
    }
    if (action.type === "fleet") {
      const result = Object.fromEntries(
        store.database
          .prepare(
            "SELECT p.id, r.project IS NOT NULL AS reserved FROM projects p LEFT JOIN vps_running r ON r.project=p.id",
          )
          .all()
          .map(({ id, reserved }) => [
            id,
            reserved ? "vps" : bots.phase(Number(id)),
          ]),
      );
      port.postMessage({ id, result });
      return;
    }
    if (action.type === "delete") {
      store.vps.assertIdle(action.id);
      if (store.vps.reserved(action.id))
        throw Error("Сначала остановите бота на VPS.");
      bots.releaseProject(action.id);
    }
    if (
      action.type === "bot" &&
      ["start", "bind", "forget", "restart"].includes(action.command.type)
    ) {
      store.vps.assertIdle(action.command.project);
      if (store.vps.reserved(action.command.project))
        throw Error(
          "Запуск закреплён за VPS. Сначала остановите службу или вручную подтвердите возврат.",
        );
    }
    const result =
      action.type === "backup"
        ? await center.handle(action.task, action.path)
        : action.type === "vps"
          ? await handleVps(action.request)
          : action.type === "bot"
            ? await handleCommand(action.command)
            : store.execute(action);
    if (action.type === "bot")
      Object.assign(result, {
        reserved: store.vps.reserved(action.command.project),
      });
    if (action.type === "read" && "selected" in result && result.selected) {
      const opening = resumePanel(result.selected);
      if (opening) {
        active++;
        void opening.finally(() => {
          active--;
        });
      }
    }
    port.postMessage({ id, result });
  } catch (error) {
    port.postMessage({
      id,
      error: error instanceof Error ? error.message : "Ошибка операции",
    });
  } finally {
    active--;
    exclusive = false;
  }
});
