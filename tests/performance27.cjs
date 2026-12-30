// Run after npm run build with node --expose-gc tests/performance27.cjs
const { Store } = require("../dist/desktop/store");
const { dashboard } = require("../dist/desktop/statsDashboard");
const { createHash } = require("node:crypto");
const { performance } = require("node:perf_hooks");
const assert = require("node:assert/strict");
const db = new Store(":memory:"),
  sql = db.database;
const g = {
  memberCount: 50000,
  members: { cache: new Map() },
  channels: { cache: new Map() },
};
db.execute({ type: "create", name: "QA" });
const now = Date.UTC(2026, 10, 30, 23),
  hour = 3600000;
const scope = () => db.credentials.history.scope(1, "b", "g");
function measure(name, fn) {
  const samples = [];
  for (let i = 0; i < 6; i++) {
    global.gc();
    const before = process.memoryUsage().heapUsed,
      t = performance.now();
    const data = fn(i);
    const ms = performance.now() - t,
      heap = (process.memoryUsage().heapUsed - before) / 1048576;
    if (i) samples.push({ ms, heap });
    if (i === 1 && data)
      console.log(
        name,
        "digest",
        createHash("sha256")
          .update(JSON.stringify(data))
          .digest("hex")
          .slice(0, 16),
      );
  }
  const median = (k) =>
    samples
      .map((x) => x[k])
      .sort((a, b) => a - b)[2]
      .toFixed(2);
  console.log(name, median("ms"), "ms", median("heap"), "MiB heap delta");
}
try {
  sql.exec("BEGIN");
  const add = sql.prepare(
    "INSERT INTO activity(project,bot,guild,bucket,user,channel,messages,last) VALUES(1,'b','g',?,?,?,?,?)",
  );
  const who = sql.prepare(
    "INSERT INTO activity_people VALUES(1,'b','g',?,?,?)",
  );
  for (let i = 0; i < 50000; i++)
    who.run(String(i), "User " + i, now - 90 * 24 * hour);
  for (let i = 0; i < 100000; i++) {
    const h = Math.floor(i / 100);
    add.run(
      now / hour - h,
      String(i % 5000),
      String((i + Math.floor(i / 5000)) % 40),
      1,
      now - h * hour,
    );
  }
  sql.exec("COMMIT");
  for (const [label, extra] of Object.entries({
    server: {},
    member: { user: "42" },
    channel: { channel: "7" },
  }))
    measure(label, () =>
      dashboard(g, scope(), { period: { days: 30 }, ...extra }, now),
    );
  measure("events", (round) => {
    sql.exec("BEGIN");
    for (let i = 0; i < 2000; i++) {
      const s = scope();
      s.modules();
      s.stats.add(
        now,
        String(i),
        "events",
        { messages: 1 },
        round + "-" + i,
        "Member " + i,
        now,
      );
    }
    sql.exec("COMMIT");
  });
  assert.equal(
    sql.prepare("SELECT sum(messages) AS n FROM activity").get().n,
    112000,
  );
  console.log(
    "SQLite MiB",
    (
      (sql.prepare("PRAGMA page_count").get().page_count *
        sql.prepare("PRAGMA page_size").get().page_size) /
      1048576
    ).toFixed(2),
  );
} finally {
  db.close();
}
