type Props = {
  labels: readonly string[];
  active: number;
  onSelect: (index: number) => void;
};

export function ModuleTabs({ labels, active, onSelect }: Props) {
  return (
    <nav className="modtabs" aria-label="Вкладки раздела">
      {labels.map((label, index) => (
        <button
          key={label}
          type="button"
          aria-pressed={active === index}
          onClick={() => onSelect(index)}
        >
          {label}
        </button>
      ))}
    </nav>
  );
}
