export type Preferences = {
  login: boolean;
  hidden: boolean;
  tray: boolean;
  notifications: boolean;
  logs: number;
  start: number[];
};
export type DesktopAPI = (
  op: "get" | "save" | "clear",
  value?: Preferences,
) => Promise<Preferences>;
export const defaults: Preferences = {
  login: false,
  hidden: false,
  tray: true,
  notifications: false,
  logs: 40,
  start: [],
};
export function normalize(value: Preferences): Preferences {
  if (
    ![20, 40, 100, 250].includes(value.logs) ||
    !Array.isArray(value.start) ||
    value.start.some((id) => !Number.isSafeInteger(id) || id < 1)
  )
    throw Error("Некорректные параметры.");
  return {
    login: value.login === true,
    hidden: value.hidden === true,
    tray: value.tray !== false,
    notifications: value.notifications === true,
    logs: value.logs,
    start: [...new Set(value.start)],
  };
}
