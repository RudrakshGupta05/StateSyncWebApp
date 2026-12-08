import { useRef, useState } from "react";
import Badge from "../../../shared/ui/Badge";
import Button from "../../../shared/ui/Button";
import Card from "../../../shared/ui/Card";
import { IconCheck } from "../../../shared/ui/Icons";
import { Input } from "../../../shared/ui/Input";
import QuestionField from "../components/QuestionField";

function isAnswered(question, value) {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "number") return !Number.isNaN(value);
  if (typeof value === "object") return Boolean(value.name);
  return true;
}

function validateEmailFormat(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim());
}

export default function RespondPage({
  form,
  draft,
  activeFieldKey = null,
  loading,
  isPreview = false,
  onUpdateDraft,
  onSubmitDraft,
  onStartNew,
  onNavigateMode,
  onCheckpointSave,
  onDeviceUiSave,
}) {
  const [errors, setErrors] = useState({});
  const [submittedJustNow, setSubmittedJustNow] = useState(false);
  const lastAdvanceAtRef = useRef(false);

  const sections = form?.sections || [];
  const sectionIndex = Math.min(
    Math.max(0, draft?.currentSectionIndex ?? 0),
    Math.max(0, sections.length - 1),
  );
  const currentSection = sections[sectionIndex];
  const sectionQuestions = (form?.questions || []).filter(
    (q) => q.sectionId === currentSection?.id,
  );

  if (loading && !form) {
    return <Card style={{ padding: 28 }}>Loading form…</Card>;
  }

  if (!form || !draft) {
    return (
      <Card style={{ padding: 28 }}>
        <p>Form could not be loaded.</p>
        <Button onClick={() => onNavigateMode(null, "dashboard")}>
          Back to Dashboard
        </Button>
      </Card>
    );
  }

  const formId = form._id || form.localId;
  const totalSections = Math.max(1, sections.length);
  const progressPct = Math.round(((sectionIndex + 1) / totalSections) * 100);
  const isLockedSubmitted =
    !isPreview &&
    draft.status === "submitted" &&
    !form.settings?.allowResponseEdits;

  function validateSection(targetQuestions) {
    const nextErrors = {};
    if (sectionIndex === 0 && form.settings?.collectEmail) {
      if (!draft.respondentEmail || !validateEmailFormat(draft.respondentEmail)) {
        nextErrors.__email = "Please enter a valid email address.";
      }
    }
    for (const q of targetQuestions) {
      const val = draft.answers?.[q.id];
      if (q.required && !isAnswered(q, val)) {
        nextErrors[q.id] = "This question is required.";
      } else if (
        q.type === "email" &&
        isAnswered(q, val) &&
        !validateEmailFormat(val)
      ) {
        nextErrors[q.id] = "Enter a valid email address.";
      }
    }
    setErrors(nextErrors);
    const firstErrorKey = Object.keys(nextErrors)[0];
    if (firstErrorKey && typeof document !== "undefined") {
      const target = document.querySelector(
        `[data-question-id="${firstErrorKey}"]`,
      );
      target?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      target?.querySelector?.("input, textarea, select")?.focus?.();
    }
    return Object.keys(nextErrors).length === 0;
  }

  function handleNextSection() {
    if (!validateSection(sectionQuestions)) return;
    lastAdvanceAtRef.current = true;
    setTimeout(() => {
      lastAdvanceAtRef.current = false;
    }, 350);
    const nextIdx = Math.min(sectionIndex + 1, totalSections - 1);
    setErrors({});
    onUpdateDraft({ currentSectionIndex: nextIdx }, { immediate: true });
    if (!isPreview) {
      onCheckpointSave?.({
        currentSectionIndex: nextIdx,
        currentSectionId: sections[nextIdx]?.id,
      });
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handlePrevSection() {
    setErrors({});
    const prevIdx = Math.max(0, sectionIndex - 1);
    onUpdateDraft({ currentSectionIndex: prevIdx }, { immediate: true });
    if (!isPreview) {
      onCheckpointSave?.({
        currentSectionIndex: prevIdx,
        currentSectionId: sections[prevIdx]?.id,
      });
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (sectionIndex < totalSections - 1) {
      handleNextSection();
      return;
    }
    if (lastAdvanceAtRef.current) {
      return;
    }
    if (!validateSection(sectionQuestions)) return;
    if (isPreview) {
      setSubmittedJustNow(true);
      return;
    }
    await onSubmitDraft(draft);
    setSubmittedJustNow(true);
  }

  if (submittedJustNow || isLockedSubmitted) {
    return (
      <div
        style={{
          maxWidth: 700,
          margin: "0 auto",
          "--accent": form.settings?.themeColor || "#2f6f5e",
        }}
      >
        <Card style={{ padding: 28 }}>
          <div className="ff-row" style={{ gap: 8, marginBottom: 10 }}>
            <Badge tone="success">
              <IconCheck /> {isPreview ? "Preview Complete" : "Response Submitted"}
            </Badge>
          </div>
          <h1 style={{ margin: "0 0 8px", fontSize: 22 }}>
            Thank you for completing {form.title || "this form"}
          </h1>
          <p style={{ margin: "0 0 18px", color: "var(--text-secondary)" }}>
            {isPreview
              ? "Preview mode does not save responses to Convex."
              : "Your response has been saved locally and queued/synced to Convex."}
          </p>
          <div className="ff-row">
            {form.settings?.allowResponseEdits && !isPreview && (
              <Button onClick={() => setSubmittedJustNow(false)}>
                Edit response
              </Button>
            )}
            <Button variant="primary" onClick={() => {
              setSubmittedJustNow(false);
              onStartNew();
            }}>
              Start new response
            </Button>
            <Button variant="ghost" onClick={() => onNavigateMode(formId, "responses")}>
              View responses
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      style={{
        maxWidth: 720,
        margin: "0 auto",
        "--accent": form.settings?.themeColor || "#2f6f5e",
      }}
    >
      <div className="ff-page-header">
        <div>
          <div className="ff-row" style={{ gap: 8, marginBottom: 6 }}>
            <Badge tone={isPreview ? "info" : "accent"}>
              {isPreview ? "Preview" : "Form"}
            </Badge>
          </div>
          <h1 className="ff-page-title">{form.title || "Untitled Form"}</h1>
          {form.description && (
            <p className="ff-page-subtitle">{form.description}</p>
          )}
        </div>

        <Button onClick={() => onNavigateMode(formId, "edit")}>
          Back to editor
        </Button>
      </div>

      {form.settings?.showProgressBar && (
        <Card style={{ padding: 14, marginBottom: 16 }}>
          <div className="ff-row-between" style={{ marginBottom: 8, fontSize: 12.5 }}>
            <span>
              Section {sectionIndex + 1} of {totalSections}:{" "}
              <strong>{currentSection?.title || `Section ${sectionIndex + 1}`}</strong>
            </span>
            <span>{progressPct}%</span>
          </div>
          <div className="ff-progress-track" aria-hidden="true">
            <div className="ff-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        </Card>
      )}

      <div className="ff-stack" data-section-id={currentSection?.id}>
        {currentSection?.description && (
          <Card style={{ padding: 14, background: "var(--bg-subtle)" }}>
            <div style={{ fontSize: 13.5, color: "var(--text-secondary)" }}>
              {currentSection.description}
            </div>
          </Card>
        )}

        {sectionIndex === 0 && form.settings?.collectEmail && (
          <Card data-question-id="__email" style={{ padding: 18 }}>
            <div className="ff-row-between" style={{ marginBottom: 6 }}>
              <label htmlFor="respondent-email" className="ff-field-label">
                Email address
                {activeFieldKey === "respondent-email" && (
                  <span className="ff-cursor-chip">
                    <span className="ff-caret-bar" aria-hidden="true" />
                    Cursor
                  </span>
                )}
              </label>
              <Badge tone="warn">Required</Badge>
            </div>
            <Input
              id="respondent-email"
              data-field-key="respondent-email"
              className={
                activeFieldKey === "respondent-email" ? "ff-field-active" : ""
              }
              type="email"
              value={draft.respondentEmail || ""}
              error={Boolean(errors.__email)}
              onFocus={() => {
                if (!isPreview) {
                  onCheckpointSave?.({
                    activeQuestionId: "__email",
                    activeFieldKey: "respondent-email",
                  });
                }
              }}
              onSelect={(e) => {
                if (!isPreview) {
                  onDeviceUiSave?.({
                    textSelection: {
                      questionId: "__email",
                      fieldKey: "respondent-email",
                      start: e.target.selectionStart,
                      end: e.target.selectionEnd,
                    },
                  });
                }
              }}
              onChange={(e) => {
                setErrors((prev) => ({ ...prev, __email: undefined }));
                onUpdateDraft({ respondentEmail: e.target.value });
              }}
              placeholder="you@example.com"
            />
            {errors.__email && (
              <div className="ff-field-error" role="alert">
                {errors.__email}
              </div>
            )}
          </Card>
        )}

        {sectionQuestions.map((question) => (
          <QuestionField
            key={question.id}
            question={question}
            value={draft.answers?.[question.id]}
            error={errors[question.id]}
            isActiveField={activeFieldKey === `resp-${question.id}`}
            onFocusQuestion={(qId) => {
              onUpdateDraft({ activeQuestionId: qId });
              if (!isPreview) {
                onCheckpointSave?.({
                  activeQuestionId: qId,
                  activeFieldKey: `resp-${qId}`,
                });
              }
            }}
            onCaretChange={(qId, fieldKey, start, end) => {
              if (!isPreview) {
                onDeviceUiSave?.({
                  textSelection: { questionId: qId, fieldKey, start, end },
                });
              }
            }}
            onChange={(val) => {
              setErrors((prev) => ({ ...prev, [question.id]: undefined }));
              onUpdateDraft((prev) => ({
                ...prev,
                activeQuestionId: question.id,
                answers: {
                  ...(prev.answers || {}),
                  [question.id]: val,
                },
              }));
            }}
          />
        ))}
      </div>

      <div className="ff-row-between ff-respond-actions" style={{ marginTop: 18 }}>
        {Object.values(errors).some(Boolean) && (
          <div
            className="ff-field-error"
            role="alert"
            style={{ width: "100%", marginBottom: 4 }}
          >
            Please fill the highlighted required field(s) above before continuing.
          </div>
        )}
        <Button
          disabled={sectionIndex === 0}
          onClick={handlePrevSection}
        >
          Previous section
        </Button>

        <div className="ff-row">
          {!isPreview && (
            <Button
              onClick={() =>
                onUpdateDraft((prev) => prev, { immediate: true })
              }
            >
              Save draft
            </Button>
          )}

          {sectionIndex < totalSections - 1 ? (
            <Button
              key="next-section-btn"
              type="button"
              variant="primary"
              onClick={handleNextSection}
            >
              Next section
            </Button>
          ) : (
            <Button
              key="submit-response-btn"
              type="submit"
              variant="primary"
            >
              {isPreview ? "Finish preview" : "Submit response"}
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}
