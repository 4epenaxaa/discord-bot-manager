import { styledPost } from "./studioModules";
import type { Scope } from "./history";
import { activeProviders } from "../shared/feeds";
import { attachments } from "./media";
import type { Guild } from "discord.js";
import type { FeedAction } from "../shared/feeds";
import { channel } from "./community";
import { post } from "./post";
import { feedDraft, formatItem, type Feeds, type Vault } from "./feeds";
import { FeedError } from "./webFeeds";

export async function feedAction(
  feeds: Feeds,
  vault: Vault,
  project: number,
  guild: Guild,
  action: FeedAction,
  scope?: Scope,
) {
  const k = [project, guild.client.user.id, guild.id] as const;
  try {
    if (
      (action.action.startsWith("twitch") &&
        !activeProviders.includes("twitch")) ||
      ("provider" in action && !activeProviders.includes(action.provider))
    )
      throw new FeedError("Источник временно отключён.");
    switch (action.action) {
      case "twitchLogin":
      case "twitchFollows":
        void feeds.twitch.start(
          k,
          vault,
          () => feeds.invalidate(k, "twitch"),
          action.action === "twitchLogin" ? action.clientId.trim() : undefined,
        );
        return;
      case "twitchCancel":
        feeds.twitch.cancel(feeds.key(k));
        return;
      case "subscriptions":
        await feeds.loadSubscriptions(k, action.provider, vault);
        return;
      case "phone":
        await feeds.telegram.begin(
          feeds.key(k),
          action.apiId,
          action.apiHash,
          action.phone,
        );
        return;
      case "code":
        await feeds.save(
          k,
          "telegram",
          await feeds.telegram.finish(
            feeds.key(k),
            action.code,
            action.password,
          ),
          vault,
        );
        return;
      case "access": {
        const { provider, token, clientId } = action;
        if (
          !["vk", "twitch"].includes(provider) ||
          !token.trim() ||
          token.length > 4096 ||
          (provider === "twitch" && !/^[a-zA-Z0-9]{5,100}$/.test(clientId))
        )
          throw new FeedError("Проверьте реквизиты приложения.");
        await feeds.save(
          k,
          provider,
          { token: token.trim(), clientId: clientId.trim() },
          vault,
        );
        return;
      }
      case "disconnect":
        feeds.forget(k, action.provider);
        return;
      case "sample":
      case "subscribe": {
        const d = feedDraft(action.draft);
        const dest = channel(guild, d.channel);
        if (action.action === "subscribe") {
          post(guild, dest, "Проверка", d.layout);
          await feeds.subscribe(k, d, vault, action.id);
          return;
        }
        const sample = await feeds.sample(k, d, vault);
        const { content, style } = formatItem(d, sample);
        await dest.send(
          scope
            ? styledPost(guild, scope, dest, content, style, sample.files, true)
            : {
                ...post(guild, dest, content, style, true),
                files: attachments(sample.files),
              },
        );
        return;
      }
      case "poll":
        await feeds.poll(k, action.id, vault);
        return;
      case "resume":
      case "pause":
      case "delete":
        feeds.change(k, action.id, action.action);
        return;
      default:
        throw new FeedError("Неизвестная команда.");
    }
  } catch (e) {
    if (e instanceof FeedError) throw e;
    throw new FeedError(
      "Операция не выполнена. Проверьте авторизацию, сеть и права бота в канале.",
    );
  }
}
