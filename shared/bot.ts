import type { Community, Rules, ModuleStatus } from "./modules";
export type Policy = import("./moderation").Options & {
  audit?: boolean;
  enabled: boolean;
  auto: boolean;
  days: number;
};
export type AuditEntry = {
  event: string;
  action: string;
  actor: string;
  target: string;
  reason: string;
  created: number;
  expires?: number | null;
};
export type ProfilePatch = { username?: string; avatar?: string | null };
export type Identity = { id: string; name: string; avatar: string | null };
export type Command =
  | {
      type: "directory";
      project: number;
      guild: string;
      kind: string;
      query: string;
    }
  | {
      type: "people";
      guild: string;
      project: number;
      task: import("./people").Task;
    }
  | {
      type: "access";
      project: number;
      guild: string;
      task: import("./access").AccessTask;
    }
  | {
      type: "studio";
      guild: string;
      project: number;
      task: import("./studio").StudioTask;
    }
  | {
      type: "stats";
      project: number;
      guild: string;
      task: import("./stats").StatsTask;
    }
  | {
      type: "journal";
      project: number;
      guild: string;
      task: import("./journal").JournalTask;
    }
  | {
      type: "memberAction";
      project: number;
      guild: string;
      request: import("./moderation").Request;
    }
  | { type: "memberInfo"; project: number; guild: string; user: string }
  | { type: "shield"; project: number; guild: string; enabled: boolean }
  | {
      type: "music";
      project: number;
      guild: string;
      music: import("./music").MusicAction;
    }
  | {
      type: "feed";
      project: number;
      guild: string;
      command: import("./feeds").FeedAction;
    }
  | {
      type: "schedule";
      project: number;
      guild: string;
      plan: import("./publications").PlanAction;
    }
  | {
      type: "ranking";
      project: number;
      guild: string;
      ranking: import("./ranking").Ranking;
      photo?: string;
    }
  | { type: "xp"; project: number; guild: string; user: string; xp: number }
  | { type: "community"; project: number; guild: string; settings: Community }
  | { type: "publish"; project: number; guild: string }
  | { type: "rules"; project: number; guild: string; rules: Rules }
  | { type: "importAudit"; project: number; guild: string }
  | { type: "moderation"; project: number; guild: string; policy: Policy }
  | { type: "profile"; project: number; botId: string; changes: ProfilePatch }
  | {
      project: number;
      type: "status";
      selectedGuild?: string;
    }
  | { project: number; type: "start" | "stop" | "restart" | "forget" }
  | { project: number; type: "bind"; token: string };
export type Status = {
  servers?: { id: string; name: string; members: number }[];
  directory?: {
    hint?: string;
    id: string;
    name: string;
    avatar?: string;
    color?: string;
  }[];
  people?: import("./people").Page;
  access?: import("./access").AccessPage;
  studio?: import("./studio").StudioPage;
  stats?: import("./stats").Dashboard;
  page?: import("./journal").Page;
  recentEvents?: import("./journal").RecentEvent[];
  batch?: import("./journal").Row[];
  media?: Uint8Array;
  result?: string;
  bot?: Identity;
  phase: "offline" | "connecting" | "online" | "failed";
  guilds: {
    musicChannels?: import("./modules").Choice[];
    music?: import("./music").MusicStatus;
    sources?: import("./feeds").FeedStatus;
    publications?: import("./publications").Publication[];
    id: string;
    name: string;
    members: number;
    connectedVoice?: number;
    canSend: boolean;
    raidUntil?: number;
    stats?: import("./stats").StatsConfig;
    journal?: import("./journal").JournalConfig;
    canAudit: boolean;
    modules: ModuleStatus;
    policy?: Policy;
    history?: AuditEntry[];
  }[];
  logs: string[];
  ping?: number;
  uptimeMs?: number;
  remoteConnected?: boolean;
  remoteError?: string;
  reserved?: boolean;
};
export const inviteOptions = [
  [128, "Просматривать журнал аудита"],
  [1024, "Просматривать каналы"],
  [2048, "Отправлять сообщения"],
  [1048576, "Подключаться к голосовому каналу"],
  [2097152, "Говорить в голосовом канале"],
  [65536, "Читать историю сообщений"],
  [8192, "Управлять сообщениями (для /mod clear)"],
] as const;
const allowed = inviteOptions.reduce<number>((mask, [bit]) => mask | bit, 0);
export function invite(id: string, permissions: number) {
  if (
    !/^\d{16,22}$/.test(id) ||
    !Number.isSafeInteger(permissions) ||
    permissions < 0 ||
    (permissions & ~allowed) !== 0 ||
    permissions > allowed
  )
    throw Error("Некорректное приглашение");
  return (
    "https://discord.com/oauth2/authorize?" +
    new URLSearchParams({
      client_id: id,
      scope: "bot applications.commands",
      permissions: String(permissions),
      integration_type: "0",
    })
  );
}
export type BotAPI = {
  vps: import("./vps").VpsAPI;
  command: (cmd: Command) => Promise<Status>;
  link: (id: string, permissions: number, copy: boolean) => Promise<void>;
  github: import("./github").Github;
  installUpdate: () => Promise<string>;
  portal: () => Promise<void>;
};
