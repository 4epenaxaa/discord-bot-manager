export type Login =
  | { method: "password"; password: string }
  | { method: "file"; key: string; passphrase?: string };
export type Host = {
  host: string;
  port: number;
  user: string;
  key: string;
  instance: string;
};
export type Check = {
  os: string;
  node: string;
  service: string;
  systemd: boolean;
  npm?: boolean;
  fingerprint: string;
};
export const operations = {
  status: "Проверить службу",
  uninstall: "Удалить бота с VPS",
  install: "Установить",
  start: "Запустить",
  stop: "Остановить",
  restart: "Перезапустить",
  update: "Обновить",
  rollback: "Откатить версию",
  access: "Изменить доступ",
} as const;
export type Operation = keyof typeof operations;
export type Role = "admin" | "observer" | "operator";
export type Remote = {
  state: string;
  discord: boolean;
  issue?: string;
  role: Role | "owner";
  grants?: { user: string; role: Role }[];
  version?: string;
  previous?: boolean;
  conflict?: boolean;
  synced?: "pull" | "push";
  syncConflict?: { direction: "pull" | "push"; pc: string; vps: string };
  archive?: string;
  bot?: string;
};
export type Task = {
  type: "operate";
  login?: Login;
  useSaved?: boolean;
  useSession?: boolean;
  action: Operation;
  acceptSnapshot?: string;
  expectedBot?: string;
  confirmation?: string;
  host: Host;
  delegated: boolean;
  user?: string;
  role?: Role | "revoke";
};
export type VpsRequest = { project: number } & (
  | Task
  | { type: "read" | "forget" | "release" | "disconnect" | "forgetPassword" }
  | { type: "identify"; host: Host }
  | {
      type: "check";
      host: Host;
      login?: Login;
      remember?: boolean;
      useSaved?: boolean;
    }
);
export type VpsResult = {
  hasPassword?: boolean;
  panel?: boolean;
  host?: Host;
  check?: Check;
  identity?: { key: string; fingerprint: string };
  remote?: Remote;
  reserved?: boolean;
};
export type VpsAPI = (request: VpsRequest) => Promise<VpsResult>;

export function canInstall(info?: Check) {
  if (!info?.systemd || !info.npm) return false;
  const [major, minor] = info.node.replace(/^v/, "").split(".").map(Number);
  return major >= 24 || (major === 22 && minor >= 13);
}
