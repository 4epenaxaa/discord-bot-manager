// Serialized into the isolated renderer. Exercise visible controls only.
module.exports = async function visitSection(title) {
  const link = Array.from(document.querySelectorAll(".serverRail button")).find(
    (b) => b.ariaLabel === title && !b.disabled && b.offsetWidth,
  );
  if (link) {
    link.click();
    return;
  }
  document.querySelector(".findButton").click();
  await new Promise((r) => setTimeout(r, 60));
  const item = Array.from(
    document.querySelectorAll(".finder20[open] .result"),
  ).find((b) => b.querySelector("span")?.firstChild?.textContent === title);
  if (!item) throw Error("Нет перехода в " + title);
  item.click();
};
