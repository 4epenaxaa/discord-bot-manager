import { inviteCommand } from "./invites";
import { roleCommand } from "./leases";
import { definition } from "./moderation";
import { infoCommand } from "./memberInfo";
import { commands } from "./ranking";
import { musicCommand } from "./music";
import { command } from "./statsCommands";
export const registry = [
  { id: "ping", label: "Проверка соединения" },
  ...[
    inviteCommand,
    roleCommand,
    definition,
    infoCommand,
    ...commands,
    musicCommand,
    command,
  ].flatMap((b) => {
    const c = b.toJSON(),
      subs = c.options?.filter((o) => o.type === 1);
    return subs?.length
      ? subs.map((o) => ({ id: c.name + " " + o.name, label: o.description }))
      : [{ id: c.name, label: c.description }];
  }),
];
