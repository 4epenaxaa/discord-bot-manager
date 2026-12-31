import {
  ApplicationCommand,
  type APIApplicationCommandOption,
} from "discord.js";

// Match the option objects returned by discord.js after a REST round trip.
export function receivedOptions(options: APIApplicationCommandOption[] = []) {
  const convert = Reflect.get(ApplicationCommand, "transformOption");
  return options.map((o) => convert.call(ApplicationCommand, o, true));
}
