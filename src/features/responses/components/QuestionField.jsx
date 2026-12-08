import Badge from "../../../shared/ui/Badge";
import Card from "../../../shared/ui/Card";
import { Input, Select, Textarea } from "../../../shared/ui/Input";

export default function QuestionField({
  question,
  value,
  error,
  disabled = false,
  isActiveField = false,
  onChange,
  onFocusQuestion,
  onCaretChange,
}) {
  const fieldKey = `resp-${question.id}`;
  const errorId = `err-${question.id}`;
  const activeClass = isActiveField ? "ff-field-active" : "";

  function handleCaret(e) {
    onCaretChange?.(
      question.id,
      fieldKey,
      e.target.selectionStart,
      e.target.selectionEnd,
    );
  }

  function renderControl() {
    if (question.type === "paragraph") {
      return (
        <Textarea
          id={fieldKey}
          data-field-key={fieldKey}
          className={activeClass}
          value={typeof value === "string" ? value : ""}
          disabled={disabled}
          error={Boolean(error)}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          placeholder={question.placeholder || "Write your response…"}
          onFocus={() => onFocusQuestion?.(question.id)}
          onSelect={handleCaret}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    }

    if (
      question.type === "short_text" ||
      question.type === "email" ||
      question.type === "number" ||
      question.type === "date"
    ) {
      const inputType =
        question.type === "short_text" ? "text" : question.type;
      return (
        <Input
          id={fieldKey}
          data-field-key={fieldKey}
          className={activeClass}
          type={inputType}
          value={value ?? ""}
          disabled={disabled}
          error={Boolean(error)}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          placeholder={question.placeholder || ""}
          onFocus={() => onFocusQuestion?.(question.id)}
          onSelect={handleCaret}
          onChange={(e) => {
            if (question.type === "number") {
              onChange(e.target.value === "" ? "" : Number(e.target.value));
            } else {
              onChange(e.target.value);
            }
          }}
        />
      );
    }

    if (question.type === "dropdown") {
      return (
        <Select
          id={fieldKey}
          data-field-key={fieldKey}
          className={activeClass}
          value={typeof value === "string" ? value : ""}
          disabled={disabled}
          error={Boolean(error)}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          onFocus={() => onFocusQuestion?.(question.id)}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">Choose an option…</option>
          {(question.options || []).map((opt, idx) => (
            <option key={idx} value={opt}>
              {opt}
            </option>
          ))}
        </Select>
      );
    }

    if (question.type === "single_choice") {
      return (
        <div className="ff-stack" style={{ gap: 8 }} role="radiogroup" aria-labelledby={`lbl-${question.id}`}>
          {(question.options || []).map((opt, idx) => {
            const checked = value === opt;
            return (
              <label
                key={idx}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "9px 12px",
                  borderRadius: "var(--radius-sm)",
                  border: checked
                    ? "1px solid var(--accent)"
                    : "1px solid var(--border-subtle)",
                  background: checked ? "var(--accent-soft)" : "var(--bg-surface)",
                  cursor: disabled ? "not-allowed" : "pointer",
                }}
              >
                <input
                  type="radio"
                  name={fieldKey}
                  checked={checked}
                  disabled={disabled}
                  onFocus={() => onFocusQuestion?.(question.id)}
                  onChange={() => onChange(opt)}
                />
                <span>{opt}</span>
              </label>
            );
          })}
        </div>
      );
    }

    if (question.type === "multiple_choice") {
      const selectedList = Array.isArray(value) ? value : [];
      return (
        <div className="ff-stack" style={{ gap: 8 }}>
          {(question.options || []).map((opt, idx) => {
            const checked = selectedList.includes(opt);
            return (
              <label
                key={idx}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "9px 12px",
                  borderRadius: "var(--radius-sm)",
                  border: checked
                    ? "1px solid var(--accent)"
                    : "1px solid var(--border-subtle)",
                  background: checked ? "var(--accent-soft)" : "var(--bg-surface)",
                  cursor: disabled ? "not-allowed" : "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onFocus={() => onFocusQuestion?.(question.id)}
                  onChange={(e) => {
                    if (e.target.checked) {
                      onChange([...selectedList, opt]);
                    } else {
                      onChange(selectedList.filter((item) => item !== opt));
                    }
                  }}
                />
                <span>{opt}</span>
              </label>
            );
          })}
        </div>
      );
    }

    if (question.type === "rating") {
      const min = question.min ?? 1;
      const max = question.max ?? 5;
      const scores = [];
      for (let i = min; i <= max; i += 1) scores.push(i);

      return (
        <div className="ff-rating-row" role="radiogroup" aria-labelledby={`lbl-${question.id}`}>
          {scores.map((num) => (
            <button
              key={num}
              type="button"
              disabled={disabled}
              className={`ff-rating-btn ${value === num ? "selected" : ""}`}
              onFocus={() => onFocusQuestion?.(question.id)}
              onClick={() => onChange(num)}
            >
              {num}
            </button>
          ))}
        </div>
      );
    }

    return null;
  }

  return (
    <Card
      data-question-id={question.id}
      selected={isActiveField}
      style={{ padding: 18 }}
    >
      <div className="ff-row-between" style={{ marginBottom: 6 }}>
        <label
          id={`lbl-${question.id}`}
          htmlFor={fieldKey}
          className="ff-field-label"
          style={{ marginBottom: 0, fontSize: 15 }}
        >
          {question.title || "Untitled question"}
          {isActiveField && (
            <span className="ff-cursor-chip">
              <span className="ff-caret-bar" aria-hidden="true" />
              Cursor
            </span>
          )}
        </label>
        {question.required && <Badge tone="warn">Required</Badge>}
      </div>

      {question.description && (
        <p style={{ margin: "0 0 12px", fontSize: 13, color: "var(--text-secondary)" }}>
          {question.description}
        </p>
      )}

      {renderControl()}

      {error && (
        <div id={errorId} className="ff-field-error" role="alert">
          {error}
        </div>
      )}
    </Card>
  );
}

