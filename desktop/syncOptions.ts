import {
  ApplicationCommand,
  type ApplicationCommandOptionData,
  type APIApplicationCommandOption,
} from "discord.js";

// Discord omits empty subcommand options while SlashCommandBuilder emits [].
// Keep the command ID, permissions and contexts when upgrading an existing schema.
export async function syncOptions(
  existing: ApplicationCommand,
  desired: APIApplicationCommandOption[] = [],
) {
  const options = desired.map((option) => {
    if (!("options" in option) || option.options?.length !== 0) return option;
    const { options: _empty, ...rest } = option;
    return rest;
  });
  if (!ApplicationCommand.optionsEqual(existing.options, options))
    await existing.edit({ options: options as ApplicationCommandOptionData[] });
}
