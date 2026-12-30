// Вернуть управление источниками и расписанием после релиза 1.0.
export const showPublications = false;
export function visibleTarget(id: string) {
  return (
    showPublications || !["youtube", "telegram", "publication"].includes(id)
  );
}
