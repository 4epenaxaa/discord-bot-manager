import {
  metrics,
  iso,
  type Metric,
  type Dashboard,
  type Totals,
} from "../shared/stats";
import { cell } from "./journalExport";
export function exportStats(d: Dashboard, format: "json" | "csv") {
  if (format === "json") return JSON.stringify(d, null, 2);
  const keys = Object.keys(metrics) as Metric[];
  const lines = [
    [
      "Группа",
      "ID",
      "Название",
      "С",
      "По",
      ...keys.map(
        (k) => metrics[k] + (["average", "voice"].includes(k) ? " (мс)" : ""),
      ),
    ]
      .map(cell)
      .join(";"),
  ];
  function add(group: string, id: string, name: string, row: Totals) {
    lines.push(
      [group, id, name, iso(d.start), iso(d.end), ...keys.map((k) => row[k])]
        .map(cell)
        .join(";"),
    );
  }
  add("Сервер", "", "Итого", d.current);
  for (const r of d.people) add("Участник", r.id, r.name, r);
  for (const r of d.channels) add("Канал", r.id, r.name, r);
  for (const r of d.series) add("Период", "", r.label, r.values);
  return "\uFEFF" + lines.join("\r\n");
}
