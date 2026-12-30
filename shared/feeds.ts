import type { Layout } from "./layout";
export const providers = {
  youtube: "YouTube",
  twitch: "Twitch",
  vk: "ВКонтакте",
  telegram: "Telegram",
};
export type Provider = keyof typeof providers;
export const activeProviders: readonly Provider[] = ["youtube", "telegram"];
export type FeedDraft = {
  provider: Provider;
  source: string;
  channel: string;
  template: string;
  layout: Layout;
  media: boolean;
};
export type Feed = FeedDraft & {
  id: string;
  paused: boolean;
  checked: number;
  error: string;
  connected: boolean;
};
export type TwitchStatus = {
  clientId: string;
  login?: string;
  busy?: "login" | "loading";
  error?: string;
  channels?: { login: string; name: string }[];
};
export type Follow = { login: string; name: string };
export type Social = "telegram" | "vk";
export type FeedAction =
  | { action: "subscriptions"; provider: Social }
  | { action: "twitchLogin"; clientId: string }
  | { action: "twitchFollows" | "twitchCancel" }
  | { action: "subscribe" | "sample"; draft: FeedDraft; id?: string }
  | { action: "poll" | "delete" | "pause" | "resume"; id: string }
  | {
      action: "access";
      provider: "vk" | "twitch";
      token: string;
      clientId: string;
    }
  | { action: "disconnect"; provider: Provider }
  | { action: "phone"; apiId: number; apiHash: string; phone: string }
  | { action: "code"; code: string; password: string };
export type Item = {
  id: string;
  title: string;
  text: string;
  url: string;
  author: string;
  images: string[];
  time: number;
  photos?: number[];
  files?: Uint8Array[];
};
export const defaultTemplate = "{author} · {title}\n{text}\n{url}";
export function render(template: string, item: Item) {
  return template
    .replace(
      /\{(author|title|text|url)\}/g,
      (_, name: "author" | "title" | "text" | "url") => item[name],
    )
    .trim();
}
export type FeedStatus = {
  subscriptions?: Partial<Record<Social, Follow[]>>;
  twitch?: TwitchStatus;
  feeds: Feed[];
  accounts: Record<Provider, boolean>;
  waiting: boolean;
};
