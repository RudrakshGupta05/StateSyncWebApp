import Button from "../../../shared/ui/Button";
import { IconPlus, IconTrash } from "../../../shared/ui/Icons";
import { Input } from "../../../shared/ui/Input";

export default function SectionTabs({
  sections,
  activeSectionId,
  activeFieldKey,
  onSelectSection,
  onAddSection,
  onUpdateSection,
  onDeleteSection,
  onFieldFocus,
}) {
  const activeSection =
    sections.find((s) => s.id === activeSectionId) || sections[0];
  const isSectionSelected =
    activeSection &&
    (activeFieldKey === `section-title-${activeSection.id}` ||
      activeFieldKey === `section-desc-${activeSection.id}`);

  return (
    <div
      className={`ff-card ${isSectionSelected ? "ff-section-card-active" : ""}`.trim()}
      style={{ padding: 14 }}
    >
      <div className="ff-row-between" style={{ marginBottom: 10 }}>
        <div className="ff-row" style={{ gap: 6 }}>
          {sections.map((section, idx) => {
            const isSelected = section.id === activeSection?.id;
            return (
              <button
                key={section.id}
                type="button"
                className={`ff-tab ${isSelected ? "active" : ""}`}
                style={{
                  border: isSelected
                    ? "1px solid var(--accent-border)"
                    : "1px solid var(--border-subtle)",
                }}
                onClick={() => onSelectSection(section.id)}
              >
                {idx + 1}. {section.title || `Section ${idx + 1}`}
              </button>
            );
          })}
        </div>
        <Button size="sm" onClick={onAddSection}>
          <IconPlus /> Add section
        </Button>
      </div>

      {activeSection && (
        <div
          data-section-id={activeSection.id}
          className="ff-section-fields"
        >
          <div>
            <label
              htmlFor={`section-title-${activeSection.id}`}
              className="ff-field-label"
            >
              Section title
              {activeFieldKey === `section-title-${activeSection.id}` && (
                <span className="ff-cursor-chip">
                  <span className="ff-caret-bar" aria-hidden="true" />
                  Cursor
                </span>
              )}
            </label>
            <Input
              id={`section-title-${activeSection.id}`}
              data-field-key={`section-title-${activeSection.id}`}
              className={
                activeFieldKey === `section-title-${activeSection.id}`
                  ? "ff-field-active"
                  : ""
              }
              value={activeSection.title}
              onFocus={() => onFieldFocus?.(`section-title-${activeSection.id}`)}
              onChange={(e) =>
                onUpdateSection(activeSection.id, { title: e.target.value })
              }
              placeholder="Section title"
            />
          </div>
          <div>
            <label
              htmlFor={`section-desc-${activeSection.id}`}
              className="ff-field-label"
            >
              Section description
              {activeFieldKey === `section-desc-${activeSection.id}` && (
                <span className="ff-cursor-chip">
                  <span className="ff-caret-bar" aria-hidden="true" />
                  Cursor
                </span>
              )}
            </label>
            <Input
              id={`section-desc-${activeSection.id}`}
              data-field-key={`section-desc-${activeSection.id}`}
              className={
                activeFieldKey === `section-desc-${activeSection.id}`
                  ? "ff-field-active"
                  : ""
              }
              value={activeSection.description || ""}
              onFocus={() => onFieldFocus?.(`section-desc-${activeSection.id}`)}
              onChange={(e) =>
                onUpdateSection(activeSection.id, {
                  description: e.target.value,
                })
              }
              placeholder="Optional instructions for this section"
            />
          </div>
          {sections.length > 1 && (
            <Button
              size="sm"
              variant="danger"
              onClick={() => onDeleteSection(activeSection.id)}
              title="Remove section"
            >
              <IconTrash /> Remove section
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

