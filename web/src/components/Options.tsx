interface Props {
  options: string[];
  onAsk: (question: string) => void;
  disabled?: boolean;
}

export function Options({ options, onAsk, disabled }: Props) {
  return (
    <ul className="options">
      {options.map((option) => (
        <li key={option}>
          <button type="button" onClick={() => onAsk(option)} disabled={disabled}>{option}</button>
        </li>
      ))}
    </ul>
  );
}
