import test from "node:test";
import assert from "node:assert/strict";
import { normalize, defaults } from "../shared/desktop";
import { defaults as look, parseLook, style } from "../ui/ThemeTools";
import { Store } from "../desktop/store";
test("Startup is opt-in and invalid project ids are rejected", () => {
  assert.deepEqual(normalize(defaults).start, []);
  assert.deepEqual(normalize({ ...defaults, start: [1, 1, 7] }).start, [1, 7]);
  assert.throws(() => normalize({ ...defaults, start: [-1] }));
  assert.throws(() => normalize({ ...defaults, logs: 0 }));
});
test("Theme accepts local backgrounds only and bounds UI zoom", () => {
  assert.deepEqual(parseLook(JSON.stringify(look)), look);
  assert.throws(() =>
    parseLook(
      JSON.stringify({ ...look, image: "https://example.com/image.jpg" }),
    ),
  );
  assert.throws(() => parseLook(JSON.stringify({ ...look, scale: 999 })));
  assert.notDeepEqual(style(look, "#ffffff"), style(look, "#000000"));
});
test("AMOLED and user-selected colors persist", () => {
  const db = new Store(":memory:");
  try {
    db.execute({ type: "appearance", theme: "amoled", accent: "#A7ed13" });
    assert.equal(db.execute({ type: "read" }).accent, "#A7ed13");
    assert.throws(() =>
      db.execute({ type: "appearance", theme: "dark", accent: "#ffff" }),
    );
  } finally {
    db.close();
  }
});
