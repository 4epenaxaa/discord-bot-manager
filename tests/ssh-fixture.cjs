let updated = false;
const { Server, utils } = require("ssh2");
const keys = utils.generateKeyPairSync("ed25519");
const server = new Server({ hostKeys: [keys.private] }, (c) => {
  c.on("error", () => {});
  c.on("authentication", (ctx) => {
    if (ctx.method === "password" && ctx.password === "local-test-only")
      return ctx.accept();
    ctx.reject(["password"]);
  });
  c.on("ready", () =>
    c.on("session", (accept) =>
      accept().on("exec", (start, _, info) => {
        const stream = start();
        if (info.command.includes("dbm-runtime.lock")) {
          stream.write("ready\n");
          stream.exit(0);
          stream.end();
          return;
        }
        if (
          info.command.includes("dbm-panel") &&
          !info.command.includes("dbm-owner")
        ) {
          let input = "";
          stream.on("data", (chunk) => (input += chunk));
          stream.on("end", () => {
            const data = JSON.parse(input.replace(/^local-test-only\n/, ""));
            if (
              data.id === "123456789012345678" &&
              [
                "status",
                "people",
                "stats",
                "access",
                "journal",
                "studio",
                "music",
                "directory",
                "memberInfo",
                "moderation",
                "ranking",
              ].includes(data.command.type)
            ) {
              if (data.command.guild || data.command.selectedGuild) {
                setTimeout(() => {
                  stream.write(
                    JSON.stringify({
                      result: {
                        phase: "online",
                        guilds: [],
                        logs: [],
                        result: data.command.type,
                      },
                    }),
                  );
                  stream.exit(0);
                  stream.end();
                }, 600);
                return;
              }
              stream.write(
                JSON.stringify({
                  result: {
                    phase: "online",
                    guilds: [],
                    logs: [],
                    bot: { id: data.id, name: "Fixture" },
                  },
                }),
              );
              stream.exit(0);
            } else stream.exit(1);
            stream.end();
          });
          return;
        }
        if (info.command.includes("dbm-owner")) {
          let input = "";
          stream.on("data", (chunk) => (input += chunk));
          stream.on("end", () => {
            const data = JSON.parse(input.replace(/^local-test-only\n/, ""));
            if (
              data.action === "update" &&
              data.expectedBot === "123456789012345678" &&
              data.files?.["manager.cjs"] &&
              JSON.parse(data.files["package.json"]).version ===
                require("../package.json").version
            )
              updated = true;
            if (
              data.action === "status" ||
              (updated && data.action === "update")
            ) {
              stream.write(
                JSON.stringify({
                  role: "owner",
                  state: "active",
                  discord: true,
                  version: updated
                    ? require("../package.json").version
                    : "0.32.0",
                  bot: "123456789012345678",
                }),
              );
              stream.exit(0);
              stream.end();
              return;
            }
            if (
              data.action === "install" &&
              data.token === "test-only" &&
              data.database &&
              data.files["manager.cjs"]
            ) {
              stream.write(
                JSON.stringify({
                  role: "owner",
                  state: "active",
                  discord: true,
                  version: "test",
                }),
              );
              stream.exit(0);
            } else stream.exit(1);
            stream.end();
          });
          return;
        }
        stream.write("DBM_CHECK\nUbuntu\nmissing\nyes\ninactive\nno\n");
        stream.exit(0);
        stream.end();
      }),
    ),
  );
});
server.listen(0, "127.0.0.1", () => process.send(server.address().port));
process.on("disconnect", () => process.exit());
setTimeout(() => process.exit(), 30000);
