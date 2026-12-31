import {
  ApplicationCommandOptionType as T,
  type ApplicationCommand,
  type ApplicationCommandManager,
  type GuildApplicationCommandManager,
  type SlashCommandBuilder,
  type ApplicationCommandOptionData,
} from "discord.js";
import { syncOptions } from "./syncOptions";

export const shortcuts = {
  mod: [
    "ban",
    "kick",
    "mute",
    "warn",
    "clear",
    "unmute",
    "voicemute",
    "voiceunmute",
    "timeout",
    "untimeout",
    "unwarn",
    "clearwarns",
    "warnings",
    "history",
    "unban",
    "slowmode",
    "lock",
    "unlock",
    "raid",
  ],
  music: ["play", "queue"],
};
export function shortcutGroup(name: string) {
  if (shortcuts.mod.includes(name)) return "mod";
  if (shortcuts.music.includes(name)) return "music";
  return undefined;
}

export async function syncShortcuts(
  manager: ApplicationCommandManager | GuildApplicationCommandManager,
  existing: Iterable<ApplicationCommand>,
  schema: Pick<SlashCommandBuilder, "name" | "toJSON">,
  enabled: boolean,
  permission?: (name: string) => bigint,
) {
  const group = schema.name as keyof typeof shortcuts;
  const list = Array.from(existing);
  const marker = group === "mod" ? " · DBM · Модерация" : " · DBM /music";
  const conflicts: string[] = [];
  for (const opt of schema.toJSON().options ?? []) {
    if (opt.type !== T.Subcommand || !shortcuts[group].includes(opt.name))
      continue;
    const name = opt.name;
    const description = opt.description + marker;
    const cmd = list.find((c) => c.type === 1 && c.name === name);
    if (
      cmd &&
      !cmd.description.endsWith(marker) &&
      !cmd.description.endsWith(" · DBM /" + group)
    ) {
      if (enabled && group === "mod") conflicts.push("/" + name);
      continue;
    }
    if (!enabled) {
      if (cmd) await cmd.delete();
    } else if (cmd) {
      await syncOptions(cmd, opt.options);
      if (group === "mod" && cmd.description !== description)
        await cmd.edit({ description });
    } else {
      await manager.create({
        name,
        description,
        options: (opt.options ?? []) as ApplicationCommandOptionData[],
        ...(permission
          ? { defaultMemberPermissions: permission(name) }
          : { contexts: [0] }),
      });
    }
  }
  if (conflicts.length)
    throw Error("Имя команды занято: " + conflicts.join(", "));
}
