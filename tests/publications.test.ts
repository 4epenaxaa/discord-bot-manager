import { message } from "../shared/layout";
import { parseDate, nextDue } from "../shared/publications";
import test from "node:test";
import assert from "node:assert/strict";
import { Store } from "../desktop/store";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { periods } from "../shared/publications";
const draft = {
  content: "Привет",
  channel: "c",
  period: "once" as const,
  zone: "Asia/Tomsk",
  due: 1000,
};
const key = [1, "bot", "g"] as const;
const noop = () => {};
function setup(path = ":memory:") {
  const store = new Store(path);
  store.execute({ type: "create", name: "A" });
  return store;
}
test("Разовая публикация переживает перезапуск, параллельную проверку и не повторяется", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dbm-post-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "test.sqlite");
  let db = setup(file);
  db.credentials.history.publications.add(...key, draft, 0);
  db.close();
  db = new Store(file);
  const q = db.credentials.history.publications;
  const messages: string[] = [];
  const tick = (time: number) =>
    q.tick(
      1,
      "bot",
      () => async (text) => messages.push(text),
      noop,
      undefined,
      () => time,
    );
  await tick(999);
  assert.equal(messages.length, 0);
  await Promise.all([tick(1000), tick(1000)]);
  db.close();
  db = new Store(file);
  await db.credentials.history.publications.tick(
    1,
    "bot",
    () => async (text) => messages.push(text),
    noop,
  );
  assert.deepEqual(messages, ["Привет"]);
  db.close();
});
test("После простоя выполняется один повтор с сохранением исходного времени", async (t) => {
  const db = setup();
  t.after(() => db.close());
  const q = db.credentials.history.publications;
  q.add(...key, { ...draft, period: "day" }, 0);
  q.add(1, "other", "g", draft, 0);
  let count = 0;
  const now = 1001 + periods.day * 4;
  await q.tick(
    1,
    "bot",
    () => async () => count++,
    noop,
    undefined,
    () => now,
  );
  assert.equal(count, 1);
  assert.equal(q.list(...key)[0].due, 1000 + 5 * periods.day);
  assert.equal(q.list(1, "other", "g")[0].state, "waiting");
});
test("Сбой одного канала не блокирует другие, сомнительная доставка требует подтверждения", async (t) => {
  const db = setup();
  t.after(() => db.close());
  const q = db.credentials.history.publications;
  const ids = ["bad", "timeout", "ok"].map((channel, i) =>
    q.add(...key, { ...draft, channel, due: draft.due + i }, 0),
  );
  let calls = 0;
  const run = () =>
    q.tick(
      1,
      "bot",
      (_, channel) => {
        if (channel === "bad") throw Error();
        return async () => {
          calls++;
          if (channel === "timeout") throw Error();
        };
      },
      noop,
    );
  await run();
  await run();
  assert.equal(calls, 2);
  assert.deepEqual(
    q.list(...key).map((x) => x.state),
    ["blocked", "review", "sent"],
  );
  q.change(...key, ids[0], "remove");
  q.change(...key, ids[1], "retry");
  await run();
  assert.equal(calls, 3);
  assert.throws(() => q.change(...key, ids[2], "retry"));
  assert.throws(() => q.add(...key, draft, 1001));
  assert.throws(() => q.add(...key, { ...draft, content: " " }, 0));
});
test("Оборванная в момент отправки задача не отправляется повторно", async (t) => {
  const db = setup();
  t.after(() => db.close());
  const q = db.credentials.history.publications;
  q.add(...key, draft, 0);
  let finish!: () => void;
  const wait = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const work = q.tick(1, "bot", () => () => wait, noop);
  q.recover(1, "bot");
  assert.equal(q.list(...key)[0].state, "review");
  finish();
  await work;
  assert.equal(q.list(...key)[0].state, "review");
});

test("Карточка, роль, тест и часовой пояс с переходом на летнее время", () => {
  const role = "123456789012345678",
    style = { embed: true, image: "https://example.org/i.png", role };
  assert.deepEqual(message("@everyone", style).allowedMentions, {
    parse: [],
    roles: [role],
  });
  assert.deepEqual(message("@everyone", style, true).allowedMentions.roles, []);
  assert.equal(message("test", style).embeds.length, 1);
  assert.throws(() => message("test", { image: "file:///x" }));
  const zone = "Europe/Berlin",
    start = parseDate("2026-03-28T12:00", zone);
  assert.equal(nextDue(start, "day", start, zone), start + 23 * periods.hour);
  assert.throws(() => parseDate("2026-03-29T02:30", zone));
});
test("При явном отказе Discord очередь повторяет отправку с задержкой", async (t) => {
  const db = setup();
  t.after(() => db.close());
  const q = db.credentials.history.publications;
  q.add(...key, draft, 0);
  let count = 0;
  const run = (time: number) =>
    q.tick(
      1,
      "bot",
      () => async () => {
        if (!count++) throw { status: 429 };
      },
      noop,
      undefined,
      () => time,
    );
  await run(1000);
  await run(2000);
  assert.equal(count, 1);
  await run(61000);
  assert.equal(q.list(...key)[0].state, "sent");
});

test("Повтор сохраняет вложение и оформление, неподдерживаемый тип отклоняется", async (t) => {
  const db = setup();
  t.after(() => db.close());
  const q = db.credentials.history.publications;
  const picture = Buffer.from("89504e470d0a1a0a", "hex");
  assert.throws(() =>
    q.add(...key, { ...draft, files: [Buffer.from("bad")] }, 0),
  );
  q.add(
    ...key,
    { ...draft, period: "hour", files: [picture], layout: { embed: true } },
    0,
  );
  const delivered: Buffer[] = [];
  for (const n of [0, 1])
    await q.tick(
      1,
      "bot",
      () => async (_, style, files) => {
        if (style.embed && files) delivered.push(files[0]);
      },
      noop,
      undefined,
      () => 1000 + n * periods.hour,
    );
  assert.deepEqual(delivered, [picture, picture]);
});

test("После пропуска несуществующего часа календарный повтор возвращается к исходному времени", async (t) => {
  const db = setup();
  t.after(() => db.close());
  const zone = "Europe/Berlin",
    due = parseDate("2026-03-28T02:30", zone);
  const q = db.credentials.history.publications;
  q.add(...key, { ...draft, zone, due, period: "day" }, 0);
  for (let i = 0; i < 2; i++) {
    const current = q.list(...key)[0].due;
    await q.tick(
      1,
      "bot",
      () => async () => {},
      noop,
      undefined,
      () => current,
    );
  }
  assert.equal(q.list(...key)[0].due, parseDate("2026-03-30T02:30", zone));
});
