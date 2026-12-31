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
  ],
  music: ["play", "skip", "stop", "queue", "volume"],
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
  for (const opt of schema.toJSON().options ?? []) {
    if (opt.type !== T.Subcommand || !shortcuts[group].includes(opt.name))
      continue;
    const name = opt.name;
    const description = opt.description + " · DBM /" + group;
    const cmd = list.find((c) => c.type === 1 && c.name === name);
    if (cmd && !cmd.description.endsWith(" · DBM /" + group)) continue;
    if (!enabled) {
      if (cmd) await cmd.delete();
    } else if (cmd) {
      await syncOptions(cmd, opt.options);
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
}
