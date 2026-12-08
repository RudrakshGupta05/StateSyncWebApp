import { useEffect, useState } from "react";
import { isLocalOnlyId } from "../../../shared/sync/syncQueue";
import Badge from "../../../shared/ui/Badge";
import Button from "../../../shared/ui/Button";
import Card from "../../../shared/ui/Card";
import {
  IconPlus,
  IconRedo,
  IconShare,
  IconUndo,
} from "../../../shared/ui/Icons";
import { Input, Textarea } from "../../../shared/ui/Input";
import QuestionEditorCard from "../components/QuestionEditorCard";
import SectionTabs from "../components/SectionTabs";
import {
  createQuestion,
  createSection,
  QUESTION_TYPES,
} from "../model/formSchema";

export default function FormEditorPage({
  form,
  loading,
  checkpoint,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onCopyShareLink,
  onUpdateForm,
  onNavigateMode,
  onCheckpointSave,
  onDeviceUiSave,
}) {
  const [fieldOverride, setFieldOverride] = useState({
    id: null,
    fieldKey: null,
    checkpointAt: 0,
  });
  const [sectionOverride, setSectionOverride] = useState({
    id: null,
    checkpointAt: 0,
  });
  const [userOpenEditorPanel, setUserOpenEditorPanel] = useState(null);

  useEffect(() => {
    function onKeyDown(e) {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) {
        if (!canUndo) return;
        e.preventDefault();
        onUndo?.();
      } else if ((key === "z" && e.shiftKey) || (key === "y" && e.ctrlKey)) {
        if (!canRedo) return;
        e.preventDefault();
        onRedo?.();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canRedo, canUndo, onRedo, onUndo]);

  const currentFormId = form?._id || form?.localId;
  const checkpointMatchesForm =
    Boolean(currentFormId) &&
    (checkpoint?.activeFormId === currentFormId ||
      checkpoint?.activeLocalFormId === currentFormId);
  const checkpointAt = checkpoint?.updatedAt || 0;

  const selectedFieldId =
    checkpointMatchesForm &&
    checkpoint?.selectedFieldId &&
    checkpointAt > fieldOverride.checkpointAt
      ? checkpoint.selectedFieldId
      : fieldOverride.id ??
        (checkpointMatchesForm ? checkpoint?.selectedFieldId : null) ??
        null;
  const activeFieldKey =
    checkpointMatchesForm &&
    checkpoint?.activeFieldKey &&
    checkpointAt > fieldOverride.checkpointAt
      ? checkpoint.activeFieldKey
      : fieldOverride.fieldKey ??
        (checkpointMatchesForm ? checkpoint?.activeFieldKey : null) ??
        null;
  const activeSectionId =
    checkpointMatchesForm &&
    checkpoint?.currentSectionId &&
    checkpointAt > sectionOverride.checkpointAt
      ? checkpoint.currentSectionId
      : sectionOverride.id ??
        (checkpointMatchesForm ? checkpoint?.currentSectionId : null) ??
        null;
  const openEditorPanel =
    userOpenEditorPanel ?? checkpoint?.openEditorPanel ?? "outline";

  const sections = form?.sections || [];
  const currentSection =
    sections.find((s) => s.id === activeSectionId) || sections[0];
  const sectionQuestions = (form?.questions || []).filter(
    (q) => q.sectionId === currentSection?.id,
  );

  function handleSelectSection(sectionId) {
    const secFieldKey = `section-title-${sectionId}`;
    setSectionOverride({ id: sectionId, checkpointAt });
    setFieldOverride({ id: null, fieldKey: secFieldKey, checkpointAt });
    const sectionIndex = sections.findIndex((s) => s.id === sectionId);
    onCheckpointSave?.({
      currentSectionId: sectionId,
      currentSectionIndex: sectionIndex >= 0 ? sectionIndex : 0,
      selectedFieldId: undefined,
      activeQuestionId: sectionId,
      activeFieldKey: secFieldKey,
    });
  }

  function handleSelectQuestion(questionId, fieldKey) {
    const resolvedFieldKey = fieldKey || `q-title-${questionId}`;
    setFieldOverride({ id: questionId, fieldKey: resolvedFieldKey, checkpointAt });
    onCheckpointSave?.({
      selectedFieldId: questionId,
      activeQuestionId: questionId,
      activeFieldKey: resolvedFieldKey,
    });
  }

  function handleFieldCaret(questionId, fieldKey, start, end) {
    onDeviceUiSave?.({
      textSelection: { questionId, fieldKey, start, end },
    });
  }

  function handleAddSection() {
    const nextSec = createSection(sections.length + 1);
    onUpdateForm(
      (prev) => ({
        ...prev,
        sections: [...prev.sections, nextSec],
      }),
      { immediate: true },
    );
    handleSelectSection(nextSec.id);
  }

  function handleUpdateSection(sectionId, patch) {
    onUpdateForm(
      (prev) => ({
        ...prev,
        sections: prev.sections.map((s) =>
          s.id === sectionId ? { ...s, ...patch } : s,
        ),
      }),
      { historyKey: `section-${sectionId}` },
    );
  }

  function handleDeleteSection(sectionId) {
    if (sections.length <= 1) return;
    const remainingSections = sections.filter((s) => s.id !== sectionId);
    const fallbackSection = remainingSections[0];
    onUpdateForm(
      (prev) => ({
        ...prev,
        sections: remainingSections,
        questions: prev.questions.filter((q) => q.sectionId !== sectionId),
      }),
      { immediate: true },
    );
    handleSelectSection(fallbackSection.id);
  }

  function handleAddQuestion(type = "short_text") {
    if (!currentSection) return;
    const newQ = createQuestion(type, currentSection.id);
    onUpdateForm(
      (prev) => ({
        ...prev,
        questions: [...prev.questions, newQ],
      }),
      { immediate: true },
    );
    handleSelectQuestion(newQ.id);
  }

  function handleUpdateQuestion(questionId, patch) {
    const structural = "type" in patch || "required" in patch || "options" in patch;
    onUpdateForm(
      (prev) => ({
        ...prev,
        questions: prev.questions.map((q) =>
          q.id === questionId ? { ...q, ...patch } : q,
        ),
      }),
      {
        immediate: structural,
        historyKey: `q-${questionId}`,
      },
    );
  }

  function handleMoveQuestion(localIndex, direction) {
    const targetIndex = localIndex + direction;
    if (targetIndex < 0 || targetIndex >= sectionQuestions.length) return;
    const sourceQ = sectionQuestions[localIndex];
    const targetQ = sectionQuestions[targetIndex];

    onUpdateForm(
      (prev) => {
        const next = [...prev.questions];
        const idxA = next.findIndex((q) => q.id === sourceQ.id);
        const idxB = next.findIndex((q) => q.id === targetQ.id);
        if (idxA === -1 || idxB === -1) return prev;
        [next[idxA], next[idxB]] = [next[idxB], next[idxA]];
        return { ...prev, questions: next };
      },
      { immediate: true },
    );
  }

  function handleDeleteQuestion(questionId) {
    onUpdateForm(
      (prev) => ({
        ...prev,
        questions: prev.questions.filter((q) => q.id !== questionId),
      }),
      { immediate: true },
    );
    if (selectedFieldId === questionId) {
      setFieldOverride({ id: null, checkpointAt });
    }
  }

  function handleTogglePublish() {
    const nextStatus = form.status === "published" ? "draft" : "published";
    onUpdateForm({ status: nextStatus }, { immediate: true });
  }

  if (loading && !form) {
    return <Card style={{ padding: 28 }}>Loading form editor…</Card>;
  }

  if (!form) {
    return (
      <Card style={{ padding: 28 }}>
        <h2 style={{ margin: "0 0 8px" }}>Form not found</h2>
        <p style={{ color: "var(--text-secondary)", marginBottom: 14 }}>
          This form could not be found in local cache or Convex.
        </p>
        <Button onClick={() => onNavigateMode(null, "dashboard")}>
          Back to Dashboard
        </Button>
      </Card>
    );
  }

  const formId = form._id || form.localId;

  return (
    <div style={{ "--accent": form.settings?.themeColor || "#2f6f5e" }}>
      <div className="ff-page-header">
        <div>
          <div className="ff-row" style={{ gap: 8, marginBottom: 4 }}>
            <Badge tone={form.status === "published" ? "success" : "neutral"}>
              {form.status === "published" ? "Published" : "Draft"}
            </Badge>
          </div>
          <h1 className="ff-page-title">{form.title || "Untitled Form"}</h1>
        </div>

        <div className="ff-row">
          <Button
            size="sm"
            variant="ghost"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo edit"
            title="Undo (Cmd/Ctrl+Z)"
          >
            <IconUndo /> Undo
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo edit"
            title="Redo (Cmd/Ctrl+Shift+Z)"
          >
            <IconRedo />
          </Button>
          <Button onClick={() => onNavigateMode(formId, "preview")}>
            Preview mode
          </Button>
          <Button onClick={() => onNavigateMode(formId, "respond")}>
            Respondent flow
          </Button>
          {form.status === "published" &&
            !isLocalOnlyId(formId) &&
            onCopyShareLink && (
              <Button
                onClick={() => onCopyShareLink(form)}
                title="Copy shareable link for anyone to fill"
              >
                <IconShare /> Share link
              </Button>
            )}
          <Button variant="primary" onClick={handleTogglePublish}>
            {form.status === "published" ? "Move to Draft" : "Publish form"}
          </Button>
        </div>
      </div>

      <div className="ff-editor-layout">
        <div className="ff-stack">
          <Card style={{ padding: 18 }}>
            <div style={{ marginBottom: 12 }} data-question-id="form-title">
              <label htmlFor="form-title-input" className="ff-field-label">
                Form title
                {activeFieldKey === "form-title" && (
                  <span className="ff-cursor-chip">
                    <span className="ff-caret-bar" aria-hidden="true" />
                    Cursor
                  </span>
                )}
              </label>
              <Input
                id="form-title-input"
                data-field-key="form-title"
                className={activeFieldKey === "form-title" ? "ff-field-active" : ""}
                value={form.title}
                onFocus={() => handleSelectQuestion("form-title", "form-title")}
                onSelect={(e) =>
                  handleFieldCaret(
                    "form-title",
                    "form-title",
                    e.target.selectionStart,
                    e.target.selectionEnd,
                  )
                }
                onChange={(e) =>
                  onUpdateForm(
                    { title: e.target.value },
                    { historyKey: "form-title" },
                  )
                }
                placeholder="Untitled Form"
                style={{ fontSize: 18, fontWeight: 600 }}
              />
            </div>

            <div data-question-id="form-description">
              <label htmlFor="form-desc-input" className="ff-field-label">
                Description
                {activeFieldKey === "form-description" && (
                  <span className="ff-cursor-chip">
                    <span className="ff-caret-bar" aria-hidden="true" />
                    Cursor
                  </span>
                )}
              </label>
              <Textarea
                id="form-desc-input"
                data-field-key="form-description"
                className={
                  activeFieldKey === "form-description" ? "ff-field-active" : ""
                }
                style={{ minHeight: 68 }}
                value={form.description}
                onFocus={() =>
                  handleSelectQuestion("form-description", "form-description")
                }
                onSelect={(e) =>
                  handleFieldCaret(
                    "form-description",
                    "form-description",
                    e.target.selectionStart,
                    e.target.selectionEnd,
                  )
                }
                onChange={(e) =>
                  onUpdateForm(
                    { description: e.target.value },
                    { historyKey: "form-desc" },
                  )
                }
                placeholder="Explain what this form collects"
              />
            </div>
          </Card>

          <SectionTabs
            sections={sections}
            activeSectionId={currentSection?.id}
            activeFieldKey={activeFieldKey}
            onSelectSection={handleSelectSection}
            onAddSection={handleAddSection}
            onUpdateSection={handleUpdateSection}
            onDeleteSection={handleDeleteSection}
            onFieldFocus={(fieldKey) => {
              setFieldOverride({ id: null, fieldKey, checkpointAt });
              onCheckpointSave?.({
                activeFieldKey: fieldKey,
                activeQuestionId: currentSection?.id,
              });
            }}
          />

          <div className="ff-stack">
            {sectionQuestions.length === 0 ? (
              <Card style={{ padding: 24, textAlign: "center" }}>
                <p style={{ margin: "0 0 12px", color: "var(--text-secondary)" }}>
                  No questions in this section yet.
                </p>
                <Button variant="primary" onClick={() => handleAddQuestion("short_text")}>
                  <IconPlus /> Add question
                </Button>
              </Card>
            ) : (
              sectionQuestions.map((question, idx) => (
                <QuestionEditorCard
                  key={question.id}
                  question={question}
                  index={idx}
                  total={sectionQuestions.length}
                  selected={selectedFieldId === question.id}
                  activeFieldKey={activeFieldKey}
                  onSelect={handleSelectQuestion}
                  onChange={(patch) => handleUpdateQuestion(question.id, patch)}
                  onMove={handleMoveQuestion}
                  onDelete={handleDeleteQuestion}
                  onFieldCaret={handleFieldCaret}
                />
              ))
            )}
          </div>
        </div>

        <aside className="ff-stack">
          <Card style={{ padding: 16 }}>
            <div className="ff-row-between" style={{ marginBottom: 10 }}>
              <strong style={{ fontSize: 13.5 }}>Add question</strong>
              <button
                type="button"
                className="ff-btn ff-btn-ghost ff-btn-sm"
                onClick={() => {
                  const next = openEditorPanel === "toolbox" ? "outline" : "toolbox";
                  setUserOpenEditorPanel(next);
                  onCheckpointSave?.({ openEditorPanel: next });
                }}
              >
                {openEditorPanel === "toolbox" ? "Outline" : "Details"}
              </button>
            </div>
            <div className="ff-toolbox-grid">
              {QUESTION_TYPES.map((typeObj) => (
                <Button
                  key={typeObj.id}
                  size="sm"
                  style={{ justifyContent: "flex-start" }}
                  onClick={() => handleAddQuestion(typeObj.id)}
                >
                  <IconPlus /> {typeObj.label}
                </Button>
              ))}
            </div>
          </Card>

          <Card style={{ padding: 16 }}>
            <strong style={{ fontSize: 13.5, display: "block", marginBottom: 8 }}>
              Section outline
            </strong>
            <div className="ff-stack" style={{ gap: 6 }}>
              {sections.map((sec, idx) => {
                const count = (form.questions || []).filter(
                  (q) => q.sectionId === sec.id,
                ).length;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    className={`ff-nav-item ${sec.id === currentSection?.id ? "active" : ""}`}
                    onClick={() => handleSelectSection(sec.id)}
                  >
                    <span className="ff-nav-item-label">
                      {idx + 1}. {sec.title || `Section ${idx + 1}`}
                    </span>
                    <span style={{ fontSize: 11.5 }}>{count}</span>
                  </button>
                );
              })}
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}
