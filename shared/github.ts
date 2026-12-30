export type Policy = {
  repo: string;
  auto: boolean;
  download: boolean;
  exit: boolean;
  vps: boolean;
};
export type UpdateState = {
  policy: Policy;
  busy: boolean;
  message: string;
  ready: string;
  latest: string;
};
export type Github = (
  action: "state" | "save" | "check" | "download" | "install" | "cancel",
  policy?: Policy,
) => Promise<UpdateState>;
