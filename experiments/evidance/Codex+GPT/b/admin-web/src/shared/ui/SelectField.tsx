interface Option {
  value: number | string;
  label: string;
}

export function SelectField({
  label,
  name,
  options,
  placeholder,
  defaultValue,
  required,
  onChange,
  value,
}: {
  label: string;
  name?: string;
  options: Option[];
  placeholder?: string;
  defaultValue?: string | number;
  required?: boolean;
  onChange?: (value: string) => void;
  value?: string;
}) {
  return (
    <label>
      {label}
      <select
        aria-label={label}
        name={name}
        required={required}
        value={value}
        defaultValue={defaultValue}
        onChange={onChange && ((event) => onChange(event.target.value))}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
