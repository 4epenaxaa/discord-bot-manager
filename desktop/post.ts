import type { Guild } from "discord.js";
import { message, type Layout } from "../shared/layout";
import type { channel } from "./community";
export function post(
  guild: Guild,
  dest: ReturnType<typeof channel>,
  content: string,
  style?: Layout,
  test = false,
) {
  const payload = message(content, style, test);
  const rights = dest.permissionsFor(guild.members.me!);
  if (payload.embeds.length && !rights?.has("EmbedLinks"))
    throw Error("Боту нужно право «Встраивать ссылки».");
  if (style?.role) {
    const role = guild.roles.cache.get(style.role);
    if (
      !role ||
      role.id === guild.id ||
      (!role.mentionable && !rights?.has("MentionEveryone"))
    )
      throw Error("Бот не может упомянуть выбранную роль.");
  }
  return payload;
}
