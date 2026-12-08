export default function Switch({
  id,
  label,
  description,
  checked,
  onChange,
  disabled = false,
}) {
  return (
    <div className="ff-switch-row">
      <div>
        <label htmlFor={id} className="ff-field-label" style={{ marginBottom: 2 }}>
          {label}
        </label>
        {description && (
          <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
            {description}
          </div>
        )}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={Boolean(checked)}
        disabled={disabled}
        className="ff-switch"
        onClick={() => onChange(!checked)}
      >
        <span className="ff-switch-thumb" />
      </button>
    </div>
  );
}

