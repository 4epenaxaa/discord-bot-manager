import { policy, Releases } from "./github";
import { checkUpdate } from "./update";
import { mkdtemp, copyFile, rm, readdir, rmdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import { writeFile as saveDiagnostics } from "node:fs/promises";
import { desktop } from "./preferences";
import { exportStats } from "./statsExport";
import { saveNew, exportRows } from "./journalExport";
import type { Status } from "../shared/bot";
import { safeStorage, shell, clipboard } from "electron";
import { invite } from "../shared/bot";
import {
  app,
  BrowserWindow,
  Tray,
  Menu,
  utilityProcess,
  ipcMain,
  dialog,
} from "electron";
import { join } from "node:path";
import type { Action, Snapshot } from "../shared/api";
let tray: Tray,
  quitting = false;
import type { Request, BackupPage } from "../shared/backup";
type CoreRequest =
  | { type: "sessionLogs"; limit: number }
  | { type: "fleet" }
  | { type: "backup"; task: Request; path?: string }
  | Action
  | { type: "vps"; request: import("../shared/vps").VpsRequest }
  | { type: "bot"; command: import("../shared/bot").Command };
type CoreResponse =
  | import("../shared/api").Fleet
  | BackupPage
  | import("../shared/vps").VpsResult
  | Snapshot
  | import("../shared/bot").Status;
function startCore(): (request: CoreRequest) => Promise<CoreResponse> {
  const wanted = new Map<number, string>();
  let execute: ((action: CoreRequest) => Promise<CoreResponse>) | undefined;
  let failures: number[] = [];
  let timer: NodeJS.Timeout | undefined;
  let logLimit = 40;
  let exhausted = false;
  function report(state: "waiting" | "failed" | "ready") {
    for (const win of BrowserWindow.getAllWindows())
      if (!win.isDestroyed()) win.webContents.send("core:state", state);
  }
  const launch = () => {
    if (quitting) return;
    try {
      execute = connect();
    } catch {
      recover();
    }
  };
  function recover() {
    execute = undefined;
    if (quitting) return;
    const now = Date.now();
    failures = failures.filter((t) => now - t < 60000);
    if (failures.length >= 3) {
      exhausted = true;
      report("failed");
      return;
    }
    report("waiting");
    timer = setTimeout(launch, [500, 2000, 5000][failures.length]);
    failures.push(now);
  }
  function connect() {
    const child = utilityProcess.fork(join(__dirname, "core.js"), [
      join(app.getPath("userData"), "manager.sqlite"),
    ]);
    let next = 0,
      online = true,
      stopping = false;
    const pending = new Map<
      number,
      { resolve: (state: CoreResponse) => void; reject: (err: Error) => void }
    >();
    child.on(
      "message",
      ({
        twitchUrl,
        id,
        result,
        error,
        vaultId,
        op,
        value,
        localBot,
        recovered,
      }) => {
        if (!online) return;
        if (localBot) {
          if (localBot.id) wanted.set(localBot.project, localBot.id);
          else wanted.delete(localBot.project);
          return;
        }
        if (recovered) {
          report("ready");
          return;
        }
        if (
          typeof twitchUrl === "string" &&
          twitchUrl.startsWith("https://id.twitch.tv/oauth2/authorize?")
        ) {
          void shell.openExternal(twitchUrl).catch(() => {});
          return;
        }
        if (vaultId) {
          let output;
          try {
            if (
              (op === "seal" || op === "open") &&
              typeof value === "string" &&
              value.length > 0 &&
              safeStorage.isEncryptionAvailable() &&
              (process.platform !== "linux" ||
                safeStorage.getSelectedStorageBackend() !== "basic_text")
            )
              output =
                op === "seal"
                  ? safeStorage.encryptString(value).toString("base64")
                  : safeStorage.decryptString(Buffer.from(value, "base64"));
          } catch {
            output = undefined;
          }
          child.postMessage({ vaultId, value: output });
          return;
        }
        const request = pending.get(id);
        pending.delete(id);
        if (error) request?.reject(Error(error));
        else request?.resolve(result);
      },
    );
    child.on("exit", () => {
      online = false;
      for (const request of pending.values())
        request.reject(
          Error(
            "Связь с ядром прервана. Проверьте результат операции перед повтором.",
          ),
        );
      pending.clear();
      app.off("will-quit", shutdown);
      recover();
    });
    const shutdown = (event: Electron.Event) => {
      if (!online) return;
      quitting = true;
      event.preventDefault();
      if (stopping) return;
      stopping = true;
      const timeout = setTimeout(() => {
        if (online) child.kill();
      }, 30000);
      child.once("exit", () => {
        clearTimeout(timeout);
        app.quit();
      });
      child.on("message", (m) => {
        if (m.stopped && online) child.kill();
      });
      child.postMessage({ shutdown: true });
    };
    app.on("will-quit", shutdown);
    if (failures.length) child.postMessage({ recover: [...wanted], logLimit });
    return (action: CoreRequest) =>
      new Promise<CoreResponse>((resolve, reject) => {
        if (!online) return reject(Error("Перезапустите приложение"));
        const id = ++next;
        pending.set(id, { resolve, reject });
        try {
          child.postMessage({ id, action });
        } catch (e) {
          pending.delete(id);
          reject(e as Error);
        }
      });
  }
  ipcMain.handle("core:retry", (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (
      !win ||
      event.senderFrame !== win.webContents.mainFrame ||
      !exhausted ||
      quitting
    )
      return;
    exhausted = false;
    failures = [Date.now()];
    report("waiting");
    launch();
  });
  app.on("before-quit", () => clearTimeout(timer));
  launch();
  return (action) => {
    if (action.type === "sessionLogs") logLimit = action.limit;
    if (
      execute &&
      action.type === "bot" &&
      ["stop", "forget"].includes(action.command.type)
    )
      wanted.delete(action.command.project);
    if (!execute || quitting)
      return Promise.reject(
        Error(
          "Ядро недоступно. Дождитесь восстановления и проверьте состояние операции.",
        ),
      );
    return execute(action);
  };
}
async function start() {
  const execute = startCore();
  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 920,
    minHeight: 660,
    backgroundColor: "#191a20",
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, "preload.js"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.setMenu(null);
  function trustedSender(event: Electron.IpcMainInvokeEvent) {
    return (
      event.sender === win.webContents &&
      event.senderFrame === win.webContents.mainFrame
    );
  }
  const updates = app.getPath("userData");
  const releases = new Releases(
    updates,
    app.getVersion(),
    await policy(updates),
  );
  let installing = false;
  const background = () => {
    if (
      !quitting &&
      !installing &&
      releases.state.policy.auto &&
      releases.state.policy.repo
    )
      void releases.run("check");
  };
  setInterval(background, 6 * 3600000).unref();
  setTimeout(background, 12000).unref();
  ipcMain.handle("github:update", async (event, action, p) => {
    if (!trustedSender(event)) throw Error("Нет доступа.");
    const s = releases.state;
    if (installing) return s;
    if (action !== "install") return releases.run(action, p);
    if (s.ready && !s.busy) {
      const error = await install(releases.file);
      if (error) s.message = error;
    }
    return s;
  });
  let exiting = false,
    restoring = false;
  app.on("before-quit", (event) => {
    if (exiting) {
      event.preventDefault();
      return;
    }
    const s = releases.state;
    if (!restoring && !installing && s.ready && s.policy.exit && !s.busy) {
      event.preventDefault();
      exiting = true;
      void install(releases.file, true)
        .catch(() => {})
        .finally(() => {
          exiting = false;
          app.quit();
        });
    }
  });
  // Windows locks the running installer until it exits.
  for (const name of await readdir(updates).catch(() => [])) {
    if (/^dbm-fetch-[a-zA-Z0-9]{6}$/.test(name)) {
      const dir = join(updates, name);
      void Promise.all(
        ["Setup.exe", "Setup.exe.sig"].map((f) =>
          rm(join(dir, f), { force: true }),
        ),
      )
        .then(() => rmdir(dir))
        .catch(() => {});
    }
    if (/^dbm-update-[a-zA-Z0-9]{6}$/.test(name))
      void rm(join(updates, name, "Setup.exe"), { force: true })
        .then(() => rmdir(join(updates, name)))
        .catch(() => {});
  }
  ipcMain.handle("desktop:update", async (event) => {
    if (!trustedSender(event)) throw Error("Нет доступа.");
    const {
      filePaths: [source],
    } = await dialog.showOpenDialog({
      title: "Выберите установщик DBM",
      filters: [{ name: "Установщик Windows", extensions: ["exe"] }],
      properties: ["openFile"],
    });
    if (!source) return "";
    return install(source);
  });
  async function install(source: string, automatic = false) {
    if (installing) return "";
    installing = true;
    try {
      const dir = await mkdtemp(join(updates, "dbm-update-"));
      const file = join(dir, "Setup.exe");
      let started = false;
      try {
        await copyFile(source, file);
        const next = await checkUpdate(file, source + ".sig", app.getVersion());
        if (!next)
          return "Эта версия уже установлена или выбрана более ранняя сборка.";
        const choice = automatic
          ? { response: 1 }
          : await dialog.showMessageBox({
              type: "question",
              message: "Установить Discord Bot Manager " + next + "?",
              detail:
                "Приложение закроется. Локальные боты остановятся. Установка выполняется в папку программ пользователя. VPS обновляется отдельно.",
              buttons: ["Отмена", "Установить"],
              defaultId: 0,
              cancelId: 0,
            });
        if (choice.response !== 1) return "";
        const child = spawn(file, ["/update", String(process.pid)], {
          cwd: dir,
          detached: true,
          stdio: "ignore",
        });
        await new Promise<void>((ok, fail) => {
          child.once("spawn", ok);
          child.once("error", fail);
        });
        started = true;
        child.unref();
        if (!automatic) app.quit();
        return "";
      } catch {
        return "Не удалось проверить или запустить установщик. Проверьте файл и подпись .exe.sig рядом с ним.";
      } finally {
        if (!started) await rm(dir, { recursive: true, force: true });
      }
    } finally {
      if (!quitting) installing = false;
    }
  }
  ipcMain.handle("discord:portal", (event) => {
    if (!trustedSender(event)) throw Error("Нет доступа.");
    return shell.openExternal("https://discord.com/developers/applications");
  });
  ipcMain.handle("discord:invite", (event, id, permissions, copy) => {
    if (!trustedSender(event)) throw Error("Нет доступа.");
    const url = invite(id, permissions);
    return copy ? clipboard.writeText(url) : shell.openExternal(url);
  });
  const show = () => {
    win.show();
    win.focus();
  };
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  ipcMain.handle("desktop:diagnostics", async (event, checks: unknown) => {
    if (
      !trustedSender(event) ||
      !checks ||
      typeof checks !== "object" ||
      Array.isArray(checks) ||
      Object.entries(checks).some(
        ([k, v]) => k.length > 128 || typeof v !== "string" || v.length > 2048,
      ) ||
      Object.keys(checks).length > 64
    )
      throw Error("Некорректный отчёт");
    const result = await dialog.showSaveDialog(win, {
      defaultPath: "DBM-diagnostics.json",
      filters: [{ name: "JSON", extensions: ["json"] }],
    });
    if (result.canceled || !result.filePath) return false;
    if (!result.filePath.toLowerCase().endsWith(".json"))
      throw Error("Выберите файл JSON");
    await saveDiagnostics(
      result.filePath,
      JSON.stringify(
        { version: app.getVersion(), at: new Date(), checks },
        null,
        2,
      ),
      "utf8",
    );
    return true;
  });
  ipcMain.handle("project:execute", async (event, action) => {
    if (!trustedSender(event)) throw Error("Нет доступа.");
    if (action.type === "backup") {
      const task: Request = action.task;
      let path: string | undefined;
      const filters = [{ name: "Discord Bot Manager", extensions: ["dbmbak"] }];
      if (task.op === "import" || task.op === "addFolder")
        path = (
          await dialog.showOpenDialog(
            win,
            task.op === "import"
              ? { properties: ["openFile"], filters }
              : { properties: ["openDirectory", "createDirectory"] },
          )
        ).filePaths[0];
      if (task.op === "logs")
        path = (
          await dialog.showSaveDialog(win, {
            defaultPath: "diagnostics-" + Date.now() + ".txt",
          })
        ).filePath;
      if (task.op === "export")
        path = (
          await dialog.showSaveDialog(win, {
            filters,
            defaultPath: "backup-" + Date.now() + ".dbmbak",
          })
        ).filePath;
      const result = (await execute({
        type: "backup",
        task,
        path,
      })) as BackupPage;
      if (task.op === "restore" && result.emergency) {
        restoring = true;
        app.relaunch();
        quitting = true;
        app.quit();
      }
      if (task.op === "open") {
        const file = result.items.find((x) => x.id === task.id)?.file;
        if (file) shell.showItemInFolder(file);
      }
      return result;
    }
    if (action.type === "bot" && action.command.type === "studio") {
      const { task, guild } = action.command;
      if (task.op === "jump" && task.kind === "sent") {
        const response = (await execute({
          type: "bot",
          command: { ...action.command, task: { op: "list" } },
        })) as Status;
        const row = response.studio?.entries.find(
          (x) => x.kind === "sent" && x.id === task.id,
        );
        if (
          !row ||
          ![guild, row.channel, row.id].every((v) => /^\d{16,22}$/.test(v))
        )
          throw Error("Сообщение не найдено.");
        await shell.openExternal(
          "https://discord.com/channels/" +
            guild +
            "/" +
            row.channel +
            "/" +
            row.id,
        );
        return { result: "Ссылка открыта." };
      }
      if (task.op === "export") {
        const data = JSON.stringify(task.doc, null, 2);
        if (data.length > 15000000) throw Error("Слишком большой файл.");
        const picked = await dialog.showSaveDialog(win, {
          defaultPath: "message-" + Date.now() + ".json",
          filters: [{ name: "JSON", extensions: ["json"] }],
        });
        if (!picked.filePath || picked.canceled) return { result: "Отменено." };
        if (!picked.filePath.toLowerCase().endsWith(".json"))
          throw Error("Нужен файл .json");
        await saveNew(picked.filePath, (append) => append(data));
        return { result: "JSON сохранён." };
      }
    }
    if (
      action.type === "bot" &&
      action.command.type === "stats" &&
      action.command.task.op === "export"
    ) {
      const ext = action.command.task.format === "csv" ? "csv" : "json";
      const picked = await dialog.showSaveDialog(win, {
        defaultPath: "stats-" + Date.now() + "." + ext,
        filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
      });
      if (picked.canceled || !picked.filePath)
        return { result: "Сохранение отменено" };
      if (!picked.filePath.toLowerCase().endsWith("." + ext))
        throw Error("Проверьте расширение файла.");
      const response = (await execute(action)) as Status;
      if (!response.stats) throw Error("Статистика недоступна.");
      const data = exportStats(response.stats, ext);
      try {
        await saveNew(picked.filePath, (append) => append(data));
      } catch {
        throw Error("Выберите новое имя файла и проверьте доступ к диску.");
      }
      return { ...response, result: "Статистика сохранена." };
    }
    if (
      action.type === "bot" &&
      action.command.type === "journal" &&
      ["export", "file"].includes(action.command.task.op)
    ) {
      const cmd = action.command,
        task = cmd.task;
      const ext =
        task.op === "file" ? "bin" : task.format === "csv" ? "csv" : "json";
      const picked = await dialog.showSaveDialog(win, {
        defaultPath: "audit-" + Date.now() + "." + ext,
        filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
      });
      const status = async (result: string) => ({
        ...(await execute({
          type: "bot",
          command: { type: "status", project: cmd.project },
        })),
        result,
      });
      if (picked.canceled || !picked.filePath)
        return status("Сохранение отменено");
      if (!picked.filePath.toLowerCase().endsWith("." + ext))
        throw Error("Проверьте расширение файла.");
      let message = "Файл сохранён";
      try {
        await saveNew(picked.filePath, async (append) => {
          if (task.op === "file") {
            const response = (await execute(action)) as Status;
            if (!response.media) throw Error("Вложение недоступно");
            await append(response.media);
          } else {
            const count = await exportRows(
              ext === "csv" ? "csv" : "json",
              task.filter,
              async (filter) => {
                const response = (await execute({
                  type: "bot",
                  command: { ...cmd, task: { ...task, filter } },
                })) as Status;
                if (!response.batch) throw Error("Нет связи с ядром");
                return response.batch;
              },
              append,
            );
            message = "Выгружено событий · " + count;
          }
        });
      } catch {
        throw Error(
          "Не удалось сохранить. Выберите новое имя файла и проверьте доступ к диску.",
        );
      }
      return status(message);
    }
    if (
      action.type === "bot" &&
      action.command.type === "music" &&
      action.command.music.action === "file"
    ) {
      const result = await dialog.showOpenDialog(win, {
        properties: ["openFile"],
        filters: [
          { name: "Аудио", extensions: ["mp3", "ogg", "wav", "opus", "flac"] },
        ],
      });
      if (result.canceled || !result.filePaths.length)
        return execute({
          type: "bot",
          command: { project: action.command.project, type: "status" },
        });
      action.command.music.path = result.filePaths[0];
    }
    return execute(action);
  });
  tray = new Tray(join(__dirname, "../../assets/icon.png"));
  tray.setToolTip("Discord Bot Manager");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Открыть", click: show },
      { label: "Выйти", click: () => app.quit() },
    ]),
  );
  const settings = desktop(win, tray, show, execute);
  tray.on("click", show);
  app.on("second-instance", show);
  win.on("close", (e) => {
    if (!quitting && settings.toTray()) {
      e.preventDefault();
      win.hide();
    }
  });
  await win.loadFile(join(__dirname, "../renderer/index.html"));
  await settings.ready();
}
app.on("before-quit", () => {
  quitting = true;
});
app.on("window-all-closed", () => {
  if (!quitting) app.quit();
});
if (!app.requestSingleInstanceLock()) app.quit();
else
  app
    .whenReady()
    .then(start)
    .catch((err) => {
      dialog.showErrorBox("Ошибка запуска", String(err));
      app.quit();
    });
