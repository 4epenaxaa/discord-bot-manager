import {
  app,
  BrowserWindow,
  Tray,
  Menu,
  Notification,
  ipcMain,
} from "electron";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { defaults, normalize, type Preferences } from "../shared/desktop";
import type { Fleet, Snapshot } from "../shared/api";
type Request =
  | { type: "fleet" | "read" }
  | { type: "sessionLogs"; limit: number }
  | {
      type: "bot";
      command: { type: "start" | "stop" | "restart"; project: number };
    };
type Run = (a: Request) => Promise<unknown>;
export function desktop(
  win: BrowserWindow,
  tray: Tray,
  show: () => void,
  execute: Run,
) {
  const file = join(app.getPath("userData"), "desktop20.json");
  let prefs = defaults,
    links: Record<number, string> = {};
  try {
    const p = JSON.parse(readFileSync(file, "utf8"));
    prefs = normalize(p);
    links = p.links ?? {};
  } catch {}
  const projects = async () =>
    ((await execute({ type: "read" })) as Snapshot).projects;
  function warn(message: string) {
    if (prefs.notifications && Notification.isSupported())
      new Notification({ title: "Discord Bot Manager", body: message }).show();
  }
  ipcMain.handle("desktop:settings", async (event, op, value?: Preferences) => {
    if (event.senderFrame !== win.webContents.mainFrame)
      throw Error("Нет доступа.");
    if (op === "clear") await win.webContents.session.clearCache();
    if (op === "save" && value) {
      const next = normalize(value);
      const all = await projects();
      const nextLinks: Record<number, string> = {};
      for (const id of next.start) {
        const item = all.find((p) => p.id === id);
        if (!item?.botName) throw Error("Сначала подключите выбранных ботов.");
        nextLinks[id] = item.botId ?? "";
      }
      if (process.platform === "win32" && (next.login || prefs.login))
        app.setLoginItemSettings({
          openAtLogin: next.login,
          path: process.execPath,
          args: app.isPackaged ? [] : [app.getAppPath()],
        });
      writeFileSync(
        file + ".tmp",
        JSON.stringify({ ...next, links: nextLinks }),
        { mode: 0o600 },
      );
      renameSync(file + ".tmp", file);
      links = nextLinks;
      prefs = next;
      await execute({ type: "sessionLogs", limit: prefs.logs });
    }
    if (op === "get") {
      const all = await projects();
      return {
        ...prefs,
        start: prefs.start.filter((id) =>
          all.some((p) => p.id === id && p.botId && p.botId === links[id]),
        ),
      };
    }
    return prefs;
  });
  let old: Fleet = {},
    last = "",
    pending = false;
  async function action(project: number, type: "start" | "stop" | "restart") {
    try {
      await execute({ type: "bot", command: { project, type } });
    } catch {
      warn("Операция не выполнена. Проверьте журнал проекта.");
      show();
    }
    void update();
  }
  async function update() {
    if (pending || win.isDestroyed()) return;
    pending = true;
    try {
      const all = await projects(),
        fleet = (await execute({ type: "fleet" })) as Fleet;
      const signature = JSON.stringify([
        fleet,
        all.map((p) => [p.id, p.name, p.botName]),
      ]);
      if (signature === last) return;
      const items: Electron.MenuItemConstructorOptions[] = [
        { label: "Открыть", click: show },
      ];
      for (const p of all) {
        const phase = fleet[p.id];
        if (phase === "failed" && old[p.id] !== "failed")
          warn("Ошибка подключения · " + p.name);
        if (!p.botName) continue;
        const active = phase === "online" || phase === "connecting";
        items.push({
          label:
            p.name.replaceAll("&", "&&") +
            " · " +
            ({
              online: "В сети",
              connecting: "Подключение",
              failed: "Ошибка",
              offline: "Остановлен",
              vps: "VPS",
            }[phase] ?? "—"),
          enabled: phase !== "vps",
          submenu: active
            ? [
                {
                  label: "Перезапустить",
                  click: () => action(p.id, "restart"),
                },
                { label: "Остановить", click: () => action(p.id, "stop") },
              ]
            : [{ label: "Запустить", click: () => action(p.id, "start") }],
        });
      }
      items.push(
        { type: "separator" },
        { label: "Выйти", click: () => app.quit() },
      );
      tray.setContextMenu(Menu.buildFromTemplate(items));
      old = fleet;
      last = signature;
    } finally {
      pending = false;
    }
  }
  const timer = setInterval(() => update().catch(() => {}), 8000);
  win.on("closed", () => clearInterval(timer));
  return {
    toTray: () => prefs.tray,
    async ready() {
      try {
        await execute({ type: "sessionLogs", limit: prefs.logs });
        await update();
        if (!prefs.hidden) show();
        for (const p of await projects())
          if (
            p.botId &&
            links[p.id] === p.botId &&
            prefs.start.includes(p.id) &&
            old[p.id] === "offline"
          )
            await action(p.id, "start");
      } catch {
        show();
      }
    },
  };
}
