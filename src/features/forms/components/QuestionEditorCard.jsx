import Badge from "../../../shared/ui/Badge";
import Button from "../../../shared/ui/Button";
import Card from "../../../shared/ui/Card";
import {
  IconArrowDown,
  IconArrowUp,
  IconPlus,
  IconTrash,
} from "../../../shared/ui/Icons";
import { Input, Select, Textarea } from "../../../shared/ui/Input";
import { hasOptions, QUESTION_TYPES } from "../model/formSchema";

export default function QuestionEditorCard({
  question,
  index,
  total,
  selected,
  activeFieldKey,
  onSelect,
  onChange,
  onMove,
  onDelete,
  onFieldCaret,
}) {
  const showOptions = hasOptions(question.type);
  const showRating = question.type === "rating";

  function handleOptionChange(optIdx, value) {
    const next = [...(question.options || [])];
    next[optIdx] = value;
    onChange({ options: next });
  }

  function handleAddOption() {
    const next = [
      ...(question.options || []),
      `Option ${(question.options?.length || 0) + 1}`,
    ];
    onChange({ options: next });
  }

  function handleRemoveOption(optIdx) {
    const next = (question.options || []).filter((_, i) => i !== optIdx);
    onChange({ options: next.length ? next : ["Option 1"] });
  }

  return (
    <Card
      selected={selected}
      data-question-id={question.id}
      style={{ padding: 18 }}
      onClick={(e) => {
        if (
          e.target instanceof Element &&
          e.target.closest("input, textarea, select, button, label")
        ) {
          return;
        }
        onSelect(question.id);
      }}
    >
      <div className="ff-row-between" style={{ marginBottom: 12 }}>
        <div className="ff-row" style={{ gap: 8 }}>
          <Badge tone={selected ? "accent" : "neutral"}>Q{index + 1}</Badge>
          <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
            {QUESTION_TYPES.find((t) => t.id === question.type)?.label ||
              question.type}
          </span>
          {question.required && <Badge tone="warn">Required</Badge>}
        </div>

        <div className="ff-row" style={{ gap: 4 }}>
          <Button
            size="sm"
            variant="ghost"
            disabled={index === 0}
            onClick={(e) => {
              e.stopPropagation();
              onMove(index, -1);
            }}
            aria-label="Move question up"
          >
            <IconArrowUp />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={index === total - 1}
            onClick={(e) => {
              e.stopPropagation();
              onMove(index, 1);
            }}
            aria-label="Move question down"
          >
            <IconArrowDown />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(question.id);
            }}
            aria-label="Remove question"
          >
            <IconTrash />
          </Button>
        </div>
      </div>

      <div className="ff-question-main-row">
        <div>
          <label className="ff-field-label" htmlFor={`q-title-${question.id}`}>
            Question prompt
            {activeFieldKey === `q-title-${question.id}` && (
              <span className="ff-cursor-chip">
                <span className="ff-caret-bar" aria-hidden="true" />
                Cursor
              </span>
            )}
          </label>
          <Input
            id={`q-title-${question.id}`}
            data-field-key={`q-title-${question.id}`}
            className={
              activeFieldKey === `q-title-${question.id}`
                ? "ff-field-active"
                : ""
            }
            value={question.title}
            onFocus={() => onSelect(question.id, `q-title-${question.id}`)}
            onSelect={(e) =>
              onFieldCaret?.(
                question.id,
                `q-title-${question.id}`,
                e.target.selectionStart,
                e.target.selectionEnd,
              )
            }
            onChange={(e) => onChange({ title: e.target.value })}
            placeholder="Ask a question..."
          />
        </div>

        <div>
          <label className="ff-field-label" htmlFor={`q-type-${question.id}`}>
            Type
          </label>
          <Select
            id={`q-type-${question.id}`}
            value={question.type}
            onChange={(e) => {
              const nextType = e.target.value;
              const patch = { type: nextType };
              if (hasOptions(nextType) && !question.options?.length) {
                patch.options = ["Option 1", "Option 2"];
              }
              if (nextType === "rating") {
                patch.min = question.min ?? 1;
                patch.max = question.max ?? 5;
                patch.step = 1;
              }
              onChange(patch);
            }}
          >
            {QUESTION_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div style={{ marginBottom: 12 }}>
        <label className="ff-field-label" htmlFor={`q-desc-${question.id}`}>
          Helper text (optional)
          {activeFieldKey === `q-desc-${question.id}` && (
            <span className="ff-cursor-chip">
              <span className="ff-caret-bar" aria-hidden="true" />
              Cursor
            </span>
          )}
        </label>
        <Textarea
          id={`q-desc-${question.id}`}
          data-field-key={`q-desc-${question.id}`}
          className={
            activeFieldKey === `q-desc-${question.id}` ? "ff-field-active" : ""
          }
          style={{ minHeight: 54 }}
          value={question.description || ""}
          onFocus={() => onSelect(question.id, `q-desc-${question.id}`)}
          onSelect={(e) =>
            onFieldCaret?.(
              question.id,
              `q-desc-${question.id}`,
              e.target.selectionStart,
              e.target.selectionEnd,
            )
          }
          onChange={(e) => onChange({ description: e.target.value })}
          placeholder="Add clarifying guidance for respondents"
        />
      </div>

      {showOptions && (
        <div
          style={{
            padding: 12,
            borderRadius: "var(--radius-sm)",
            background: "var(--bg-canvas)",
            marginBottom: 12,
          }}
        >
          <div className="ff-field-label">Choices</div>
          <div className="ff-stack" style={{ gap: 8 }}>
            {(question.options || []).map((opt, optIdx) => (
              <div
                key={optIdx}
                style={{ display: "flex", alignItems: "center", gap: 8 }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Input
                    value={opt}
                    onChange={(e) => handleOptionChange(optIdx, e.target.value)}
                    aria-label={`Option ${optIdx + 1}`}
                  />
                </div>
                {(question.options || []).length > 1 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleRemoveOption(optIdx)}
                    aria-label="Remove option"
                  >
                    <IconTrash />
                  </Button>
                )}
              </div>
            ))}
            <div>
              <Button size="sm" onClick={handleAddOption}>
                <IconPlus /> Add option
              </Button>
            </div>
          </div>
        </div>
      )}

      {showRating && (
        <div
          className="ff-row"
          style={{
            padding: 12,
            borderRadius: "var(--radius-sm)",
            background: "var(--bg-canvas)",
            marginBottom: 12,
          }}
        >
          <div style={{ width: 110 }}>
            <label className="ff-field-label">Scale min</label>
            <Input
              type="number"
              min={0}
              max={5}
              value={question.min ?? 1}
              onChange={(e) => onChange({ min: Number(e.target.value) || 1 })}
            />
          </div>
          <div style={{ width: 110 }}>
            <label className="ff-field-label">Scale max</label>
            <Input
              type="number"
              min={2}
              max={10}
              value={question.max ?? 5}
              onChange={(e) => onChange({ max: Number(e.target.value) || 5 })}
            />
          </div>
        </div>
      )}

      <div className="ff-question-footer">
        <label
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={Boolean(question.required)}
            onChange={(e) => onChange({ required: e.target.checked })}
          />
          Required answer
        </label>

        {!showOptions && !showRating && (
          <div className="ff-question-placeholder">
            {activeFieldKey === `q-placeholder-${question.id}` && (
              <div style={{ marginBottom: 4 }}>
                <span className="ff-cursor-chip" style={{ marginLeft: 0 }}>
                  <span className="ff-caret-bar" aria-hidden="true" />
                  Placeholder cursor
                </span>
              </div>
            )}
            <Input
              data-field-key={`q-placeholder-${question.id}`}
              className={
                activeFieldKey === `q-placeholder-${question.id}`
                  ? "ff-field-active"
                  : ""
              }
              value={question.placeholder || ""}
              onFocus={() =>
                onSelect(question.id, `q-placeholder-${question.id}`)
              }
              onSelect={(e) =>
                onFieldCaret?.(
                  question.id,
                  `q-placeholder-${question.id}`,
                  e.target.selectionStart,
                  e.target.selectionEnd,
                )
              }
              onChange={(e) => onChange({ placeholder: e.target.value })}
              placeholder="Placeholder text"
              aria-label="Placeholder text"
            />
          </div>
        )}
      </div>
    </Card>
  );
}

