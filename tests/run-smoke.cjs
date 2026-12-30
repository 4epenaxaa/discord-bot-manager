const { fork, spawn } = require("node:child_process");
const server = fork("tests/ssh-fixture.cjs");
let started = false;
server.once("exit", () => {
  if (!started) process.exitCode = 1;
});
server.once("message", (port) => {
  started = true;
  const desktop = spawn(
    require("electron"),
    [process.argv[2] ?? "tests/functional26.cjs"],
    {
      stdio: "inherit",
      env: { ...process.env, DBM_TEST_PORT: String(port) },
    },
  );
  desktop.once("exit", (code) => {
    if (server.connected) server.disconnect();
    process.exitCode = code ?? 1;
  });
});
