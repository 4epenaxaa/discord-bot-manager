import { contextBridge, ipcRenderer, webFrame } from "electron";
import type { Execute } from "../shared/api";
import type { BotAPI } from "../shared/bot";
const execute: Execute = (action) =>
  ipcRenderer.invoke("project:execute", action);
const bot: BotAPI = {
  vps: (request) =>
    ipcRenderer.invoke("project:execute", { type: "vps", request }),
  command: (command) =>
    ipcRenderer.invoke("project:execute", { type: "bot", command }),
  github: (action, p) => ipcRenderer.invoke("github:update", action, p),
  installUpdate: () => ipcRenderer.invoke("desktop:update"),
  portal: () => ipcRenderer.invoke("discord:portal"),
  link: (id, permissions, copy) =>
    ipcRenderer.invoke("discord:invite", id, permissions, copy),
};
contextBridge.exposeInMainWorld("manager", {
  zoom: (n: number) => {
    if (Number.isFinite(n) && n >= 80 && n <= 125)
      webFrame.setZoomFactor(n / 100);
  },
  desktop: (op: string, value?: import("../shared/desktop").Preferences) =>
    ipcRenderer.invoke("desktop:settings", op, value),
  saveReport: (checks: Record<string, string>) =>
    ipcRenderer.invoke("desktop:diagnostics", checks),
  audioCheck: () =>
    ipcRenderer.invoke("project:execute", { type: "audioCheck" }),
  retryCore: () => ipcRenderer.invoke("core:retry"),
  execute,
  bot,
  fleet: () => ipcRenderer.invoke("project:execute", { type: "fleet" }),
  backup: (task: import("../shared/backup").Request) =>
    ipcRenderer.invoke("project:execute", { type: "backup", task }),
});

ipcRenderer.on("core:state", (_, state) => {
  window.dispatchEvent(new CustomEvent("dbm-core", { detail: state }));
  if (state === "ready") window.dispatchEvent(new Event("dbm-panel"));
});
