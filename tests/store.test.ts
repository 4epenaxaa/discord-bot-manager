import { initialStats } from "../shared/stats";
import { initialJournal } from "../shared/journal";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../desktop/store";
test("Проекты, последняя рабочая область и палитра переживают перезапуск", () => {
  const dir = mkdtempSync(join(tmpdir(), "manager-"));
  const path = join(dir, "test.sqlite");
  let db = new Store(path);
  try {
    const first = db.execute({ type: "create", name: "Альфа" });
    db.execute({ type: "create", name: "Beta" });
    db.execute({ type: "select", id: first.selected! });
    db.execute({
      type: "appearance",
      theme: "light",
      accent: "#49cdac",
    });
    const profile = {
      id: "123456789012345678",
      name: "Nova",
      avatar: "avatar.png",
    };
    db.credentials.save(first.selected!, profile, "sealed");
    const before = db.execute({ type: "read" });
    db.close();
    db = new Store(path);
    assert.deepEqual({ ...db.credentials.find(first.selected!) }, profile);
    assert.equal(before.projects.length, 2);
    assert.equal(before.selected, first.selected);
    assert.deepEqual(db.execute({ type: "read" }), before);
  } finally {
    db.close();
    rmSync(dir, { recursive: true });
  }
});
test("Невалидные команды не меняют состояние", () => {
  const db = new Store(":memory:");
  const state = db.execute({ type: "create", name: "Test" });
  for (const name of [" ", " Test ", "X".repeat(41)])
    assert.throws(() => db.execute({ type: "create", name }));
  assert.throws(() => db.execute({ type: "select", id: 55 }));
  assert.throws(() =>
    db.execute({ type: "appearance", theme: "dark", accent: "red" }),
  );
  assert.deepEqual(db.execute({ type: "read" }), state);
  db.close();
});

test("Удаление проекта очищает привязку и выбирает оставшийся проект", () => {
  const db = new Store(":memory:");
  db.execute({ type: "create", name: "A" });
  db.execute({ type: "create", name: "B" });
  db.credentials.save(2, { id: "123", name: "Nova", avatar: "pic" }, "sealed");
  assert.equal(db.execute({ type: "read" }).projects[1].avatar, "pic");
  assert.equal(db.execute({ type: "delete", id: 2 }).selected, 1);
  assert.equal(db.credentials.secret(2), undefined);
  assert.equal(db.execute({ type: "delete", id: 1 }).selected, null);
  db.close();
});

test("После перезапуска модули изолированы по проекту, боту и серверу", () => {
  const dir = mkdtempSync(join(tmpdir(), "dbm-modules-"));
  const path = join(dir, "test.sqlite");
  let db = new Store(path);
  try {
    const a = db.execute({ type: "create", name: "A" }).selected!;
    const b = db.execute({ type: "create", name: "B" }).selected!;
    const keys: [number, string, string][] = [
      [a, "bot", "guild"],
      [b, "bot", "guild"],
      [a, "other", "guild"],
      [a, "bot", "other"],
    ];
    const snapshots = keys.map((key, i) => {
      const scope = db.credentials.history.scope(...key);
      const base = scope.modules();
      const config = {
        ...base,
        peopleEnabled: true,
        community: { ...base.community, welcome: "Привет " + i },
        rules: { ...base.rules, enabled: true, words: "фраза" + i },
        ranking: { ...base.ranking, enabled: true, voice: 10 + i },
        stats: { ...initialStats, enabled: true, zone: i },
        journal: { ...initialJournal, enabled: true, text: i === 0 },
        moderation: { ttl: 7 + i, notify: i === 1 },
      };
      scope.saveModules(config, "test");
      return config;
    });
    db.close();
    db = new Store(path);
    keys.forEach((key, i) =>
      assert.deepEqual(
        db.credentials.history.scope(...key).modules(),
        snapshots[i],
      ),
    );
    const one = db.credentials.history.scope(...keys[0]);
    one.saveModules({ ...one.modules(), peopleEnabled: false }, "test");
    db.close();
    db = new Store(path);
    keys.forEach((key, i) =>
      assert.deepEqual(db.credentials.history.scope(...key).modules(), {
        ...snapshots[i],
        peopleEnabled: i !== 0,
      }),
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true });
  }
});
