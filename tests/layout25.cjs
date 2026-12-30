// Executed inside the hidden, offline renderer with synthetic Discord names.
module.exports = async function layout(names) {
  const problems = [];
  function click(selector) {
    const button = document.querySelector(selector);
    if (!button)
      throw Error(
        selector +
          " " +
          document.querySelector(".workspace>main")?.innerText.slice(-200),
      );
    button.click();
  }
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  for (const title of ["Обзор", ...names]) {
    await window.visitSection(title);
    await wait(180);
    if (document.querySelector(".directory20"))
      throw Error("Unexpected server directory");
    if (title === "Резервные копии") {
      const tiles = document.querySelectorAll(".backupOverview > div");
      if (tiles.length !== 3) throw Error("Missing backup totals");
      for (const tile of tiles) {
        const value = tile.querySelector("strong").getBoundingClientRect();
        const bounds = tile.getBoundingClientRect();
        if (
          value.left - bounds.left < 10 ||
          bounds.bottom - value.bottom < 10 ||
          parseFloat(getComputedStyle(tile).paddingTop) < 10
        )
          problems.push([innerWidth, "Backup padding"]);
      }
    }
    if (title === "Музыка") {
      const slider = document.querySelector(".volumeSlider input");
      if (slider?.offsetWidth) {
        const icon = slider
          .closest("label")
          .querySelector("svg")
          .getBoundingClientRect();
        const range = slider.getBoundingClientRect();
        if (Math.abs(icon.y + icon.height / 2 - range.y - range.height / 2) > 2)
          problems.push([innerWidth, "volume alignment", icon.y, range.y]);
      }
    }
    if (title === "Музыка") {
      click(".channelStrip .open24");
      await wait(100);
      const dialog = document.querySelector(".channelStrip dialog[open]");
      const icon = dialog
        .querySelector(".voiceCaption svg")
        .getBoundingClientRect();
      const field = dialog.querySelector("select").getBoundingClientRect();
      if (
        !icon.width ||
        field.width < 180 ||
        (icon.right > field.left &&
          icon.bottom > field.top &&
          icon.top < field.bottom)
      )
        problems.push([innerWidth, title, "voice icon overlap"]);
      dialog.close();
    }
    const main = document.querySelector(".workspace>main");
    const overflow = [
      ...document.querySelectorAll(
        ".workspace,.workspace>main,.context24,.serverRail,.workspaceTop,.chapterBody,.peopleContent,.entityField,.quick24,.playBody",
      ),
    ]
      .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 2)
      .map((e) => [e.className, e.scrollWidth - e.clientWidth]);
    if (overflow.length || !main.innerText.trim())
      problems.push([innerWidth, title, overflow]);
  }

  click('.serverRail button[title="Обзор"]');
  await wait(300);
  click('.serverRail button[aria-label="Настройки"]');
  await wait(250);
  if (
    document.querySelectorAll(".preferencesNav button").length !== 4 ||
    document.querySelector(".serverRail button:disabled")
  )
    throw Error("Settings navigation");
  click(".preferencesNav button:nth-child(2)");
  await wait(200);
  const card = document.querySelector(".lookGrid > section");
  if (!card?.querySelector(".swatches") || !card.querySelector(".open24"))
    throw Error("Appearance split");
  const previousCommand = window.manager.bot.command;
  window.manager.bot.command = async (t) => {
    if (t.type === "status") await wait(800);
    return previousCommand(t);
  };
  click('.serverRail button[aria-label="Команды"]');
  await wait(100);
  window.manager.bot.command = previousCommand;
  if (
    !document.querySelector(".serverRail") ||
    document.body.innerText.includes("Загружаем профиль")
  )
    throw Error("Profile reload on return");
  await wait(400);
  if (!document.querySelector(".commandEditor"))
    throw Error("Return from preferences");
  click('.serverRail button[aria-label="Обзор"]');
  await wait(200);
  async function openGuide() {
    click('.serverRail button[aria-label="Настройки"]');
    await wait(240);
    click(".openGuide29");
    await wait(220);
  }
  async function guideStep(n) {
    await wait(150);
    const el = document.querySelector(".guide29[data-step='" + n + "']");
    const profile = document.querySelector("#module-settings .botProfile29");
    if (
      !profile ||
      profile.getBoundingClientRect().top - el.getBoundingClientRect().bottom <
        12
    )
      throw Error("Missing profile spacing at step " + n);
    if (!el?.offsetWidth || el.scrollWidth > el.clientWidth + 1)
      throw Error(
        "Wizard step " +
          n +
          " width " +
          el?.clientWidth +
          " / " +
          el?.scrollWidth,
      );
  }
  await openGuide();
  await guideStep(4);
  let started = false;
  window.manager.bot.command = async (t) => {
    if (t.type === "start") started = true;
    if (t.type !== "start" && t.type !== "status") return previousCommand(t);
    const snapshot = await previousCommand({ ...t, type: "status" });
    return {
      ...snapshot,
      phase: started ? "online" : "offline",
      reserved: false,
      remoteConnected: false,
      guilds: [],
      servers: [],
    };
  };
  window.dispatchEvent(new Event("dbm-panel"));
  await guideStep(3);
  click(".guide29 .primary");
  await guideStep(3);
  if (
    !started ||
    !document.querySelector(".guide29").innerText.includes("Пригласить бота")
  )
    throw Error("Server invitation step");
  window.manager.bot.command = async (t) => {
    const snapshot = await previousCommand(t);
    if (t.type !== "status") return snapshot;
    return {
      ...snapshot,
      guilds: snapshot.guilds.map((g) => ({
        ...g,
        modules: {
          ...g.modules,
          membersReady: false,
          contentReady: false,
          membersAllowed: true,
          contentAllowed: true,
        },
      })),
    };
  };
  window.dispatchEvent(new Event("dbm-panel"));
  await guideStep(4);
  const permissions = document.querySelectorAll(".guide29 .intentRows b");
  if (
    permissions.length !== 2 ||
    [...permissions].some((el) => el.textContent !== "Включено в Discord")
  )
    throw Error("Portal permissions shown as inactive");
  window.manager.bot.command = previousCommand;
  window.dispatchEvent(new Event("dbm-panel"));
  await guideStep(4);
  click(".guide29 .primary");
  await guideStep(5);
  click(".lessonList button:nth-child(2)");
  await wait(60);
  click(".lessonHint button");
  await wait(180);
  click(".guideReturn button");
  await guideStep(5);
  if (
    !document.querySelector(
      ".lessonList button:nth-child(2)[aria-pressed=true]",
    )
  )
    throw Error("Lesson lost");
  click(".guideHead button");
  await wait(150);
  await openGuide();
  await guideStep(5);
  click(".guide29 .primary");
  await guideStep(6);
  click(".guide29 .primary");
  await wait(150);
  if (document.querySelector(".setup20")) throw Error("Cannot finish guide");
  await openGuide();
  await guideStep(4);
  click(".guideHead button");
  await wait(150);
  // Simulate the first request failing and the user retrying it.
  const api = window.manager.bot,
    original = api.command;
  let saved,
    saveFailed = false;
  let failed = false,
    lookupFailed = false;
  api.command = async (t) => {
    if (t.type === "directory" && t.kind === "Участники" && !lookupFailed) {
      lookupFailed = true;
      throw Error("offline");
    }
    if (t.type !== "people") return original(t);
    if (!failed) {
      failed = true;
      throw Error("Проверка соединения");
    }
    const result = await original(t);
    result.people.config.rules[0].role = "333333333333333333";
    result.people.config.notices.find((n) => n.event === "join").channel =
      "444444444444444444";
    if (t.task.op === "save" && !saveFailed) {
      saveFailed = true;
      throw Error("Ошибка сохранения");
    }
    if (t.task.op === "save") saved = structuredClone(t.task.config);
    if (saved) result.people.config = structuredClone(saved);
    result.people.history =
      innerWidth < 1000
        ? []
        : [
            {
              at: Date.now(),
              user: "111111111111111111",
              detail: "Сообщение отправлено · 111111111111111111",
            },
          ];
    return result;
  };
  click('.serverRail button[title="Участники"]');
  await wait(300);
  const retry = document.querySelector(".loadState25 button");
  if (!retry) problems.push("retry missing");
  else {
    retry.click();
    await wait(250);
    const save = document.querySelector(".people17>footer [data-save]");
    if (!save.disabled) problems.push("save without changes");
    const verifyBox = (selector) => {
      const el = document.querySelector(selector);
      if (!el?.offsetWidth || el.scrollWidth > el.clientWidth + 2)
        problems.push(["overflow", selector]);
    };
    verifyBox(".noticeRows24");
    click(".peopleIndex button:nth-child(3)");
    await wait(160);
    verifyBox(".peopleContent");
    click(".people17 [data-inspect='Временные']");
    await wait(160);
    click(".people17 .peopleContent .open24");
    await wait(120);
    click("dialog[open] .entityOpen");
    await wait(220);
    click(".entityMenu:popover-open .entityResults button");
    await wait(250);
    verifyBox(".entityMenu:popover-open .entityOption");
    click(".entityMenu:popover-open .entityOption");
    await wait(140);
    verifyBox("dialog[open] .entityField");
    click("dialog[open] .dismiss24");
    await wait(100);
    click(".people17 [data-return]");
    await wait(120);
    click(".peopleIndex button:last-child");
    await wait(250);
    const history = document.querySelector(".peopleContent").innerText;
    if (
      innerWidth < 1000
        ? !history.includes("Событий пока нет")
        : !history.includes("Сообщение отправлено") ||
          history.includes("111111111111111111")
    )
      problems.push(["history", history.slice(-140)]);
  }
  click(".peopleIndex button:first-child");
  await wait(160);
  click(".noticeRows24 .open24");
  await wait(150);
  const channel = document.querySelector(
    "dialog[open] option[value='dm']",
  ).parentElement;
  channel.value = "dm";
  channel.dispatchEvent(new Event("change", { bubbles: true }));
  await wait(120);
  click("dialog[open] .primary");
  await wait(130);
  if (document.querySelector(".people17>footer [data-save]").disabled)
    problems.push("pending changes");
  click(".people17>footer [data-save]");
  await wait(180);
  if (
    !document
      .querySelector(".people17>footer output")
      .innerText.includes("Ошибка сохранения") ||
    document.querySelector(".people17>footer [data-save]").disabled
  )
    problems.push("draft after failure");
  click(".people17>footer [data-save]");
  await wait(250);
  if (
    saved?.notices.find((n) => n.event === "join")?.channel !== "dm" ||
    !document.querySelector(".people17>footer [data-save]").disabled
  )
    problems.push("save");
  click("dialog.ask20[open] .closeAsk24");
  click(".people17>footer button:not(.back24):not([data-save])");
  await wait(250);
  if (
    !document
      .querySelector(".noticeRows24 .open24")
      .innerText.includes("Личные сообщения")
  )
    problems.push("reload");

  const jump = async (group, label) => {
    const link = [...document.querySelectorAll(group + " button")].find(
      (b) => b.innerText.trim() === label,
    );
    if (!link) throw Error("Нет перехода " + label);
    link.click();
    await wait(100);
  };
  await jump(".peopleIndex", "Баннеры");
  for (const [label, id] of [
    ["Библиотека шаблонов", "bannerLibrary"],
    ["Фоновое изображение", "bannerBackground"],
  ]) {
    await jump(".people17 .quick24", label);
    const dialog = document.querySelector("#" + id + " dialog[open]");
    if (!dialog) throw Error(label);
    dialog.close();
  }
  for (let n = 0; n < 2; n++) {
    await jump(".people17 .quick24", "Слои баннера");
    if (!document.querySelector("[data-layers][data-return]"))
      problems.push("layers");
  }
  click("[data-layers]");
  await wait(100);
  if (!document.querySelector("[data-layers][data-inspect]"))
    problems.push("banner back");
  api.command = original;
  return problems;
};
