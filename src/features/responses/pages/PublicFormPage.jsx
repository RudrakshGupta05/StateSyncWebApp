import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { createId } from "../../../shared/sync/syncQueue";
import Badge from "../../../shared/ui/Badge";
import Button from "../../../shared/ui/Button";
import Card from "../../../shared/ui/Card";
import { IconCheck, IconOffline } from "../../../shared/ui/Icons";
import { Input } from "../../../shared/ui/Input";
import QuestionField from "../components/QuestionField";
import { responsesApi } from "../api/responsesApi";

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

function draftStorageKey(formId) {
  return `formflow_public_draft_${formId}`;
}

function pendingStorageKey(formId) {
  return `formflow_public_pending_${formId}`;
}

function loadSavedPublicDraft(formId) {
  if (typeof window === "undefined" || !formId) {
    return {
      clientResponseId: createId("pub-resp"),
      respondentEmail: "",
      answers: {},
      currentSectionIndex: 0,
    };
  }
  try {
    const raw = window.localStorage.getItem(draftStorageKey(formId));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        return {
          clientResponseId: parsed.clientResponseId || createId("pub-resp"),
          respondentEmail: parsed.respondentEmail || "",
          answers: parsed.answers || {},
          currentSectionIndex: parsed.currentSectionIndex ?? 0,
        };
      }
    }
  } catch {
    // ignore corrupted local storage
  }
  return {
    clientResponseId: createId("pub-resp"),
    respondentEmail: "",
    answers: {},
    currentSectionIndex: 0,
  };
}

function loadPendingPublicSubmission(formId) {
  if (typeof window === "undefined" || !formId) return null;
  try {
    const raw = window.localStorage.getItem(pendingStorageKey(formId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export default function PublicFormPage({ formId }) {
  const form = useQuery(
    responsesApi.getPublicFormQuery,
    formId ? { formId } : "skip",
  );
  const submitPublicMutation = useMutation(responsesApi.submitPublicMutation);

  const [draft, setDraft] = useState(() => loadSavedPublicDraft(formId));
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const lastAdvanceAtRef = useRef(false);
  const [submittedState, setSubmittedState] = useState(() =>
    loadPendingPublicSubmission(formId) ? "queued-offline" : null,
  );
  const [submitError, setSubmitError] = useState("");
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );

  const flushPendingSubmission = useCallback(async () => {
    const pending = loadPendingPublicSubmission(formId);
    if (!pending) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    try {
      await submitPublicMutation(pending);
      window.localStorage.removeItem(pendingStorageKey(formId));
      window.localStorage.removeItem(draftStorageKey(formId));
      setSubmittedState("submitted");
      setSubmitError("");
    } catch (err) {
      setSubmitError(err?.message || "Could not submit queued response.");
    }
  }, [formId, submitPublicMutation]);

  useEffect(() => {
    function onOnline() {
      setIsOnline(true);
      flushPendingSubmission();
    }
    function onOffline() {
      setIsOnline(false);
    }
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    const timer = setTimeout(() => {
      flushPendingSubmission();
    }, 0);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [flushPendingSubmission]);

  function updateDraft(patch) {
    setDraft((prev) => {
      const next =
        typeof patch === "function" ? patch(prev) : { ...prev, ...patch };
      try {
        window.localStorage.setItem(draftStorageKey(formId), JSON.stringify(next));
      } catch {
        // ignore quota issues
      }
      return next;
    });
  }

  if (form === undefined) {
    return (
      <main className="ff-public-shell">
        <Card style={{ padding: 28, maxWidth: 700, margin: "0 auto" }}>
          Loading form…
        </Card>
      </main>
    );
  }

  if (form === null) {
    return (
      <main className="ff-public-shell">
        <Card style={{ padding: 28, maxWidth: 640, margin: "0 auto" }}>
          <Badge tone="warn">Form Unavailable</Badge>
          <h1 style={{ margin: "12px 0 8px", fontSize: 21 }}>
            This form is not accepting responses
          </h1>
          <p style={{ margin: "0 0 18px", color: "var(--text-secondary)" }}>
            The link may be incorrect, moved back to Draft, or deleted by its owner.
          </p>
          <Button
            variant="primary"
            onClick={() => {
              window.location.hash = "#/dashboard";
            }}
          >
            Go to FormFlow
          </Button>
        </Card>
      </main>
    );
  }

  const sections = form.sections || [];
  const totalSections = Math.max(1, sections.length);
  const sectionIndex = Math.min(
    Math.max(0, draft.currentSectionIndex ?? 0),
    totalSections - 1,
  );
  const currentSection = sections[sectionIndex];
  const sectionQuestions = (form.questions || []).filter(
    (q) => q.sectionId === currentSection?.id,
  );
  const progressPct = Math.round(((sectionIndex + 1) / totalSections) * 100);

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
    setErrors({});
    updateDraft({ currentSectionIndex: Math.min(sectionIndex + 1, totalSections - 1) });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handlePrevSection() {
    setErrors({});
    updateDraft({ currentSectionIndex: Math.max(0, sectionIndex - 1) });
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
    setSubmitting(true);
    setSubmitError("");

    const payload = {
      formId,
      clientResponseId: draft.clientResponseId || createId("pub-resp"),
      operationId: createId("pub-op"),
      respondentEmail: draft.respondentEmail?.trim() || undefined,
      answers: draft.answers || {},
      currentSectionIndex: sectionIndex,
    };

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      window.localStorage.setItem(pendingStorageKey(formId), JSON.stringify(payload));
      setSubmittedState("queued-offline");
      setSubmitting(false);
      return;
    }

    try {
      await submitPublicMutation(payload);
      window.localStorage.removeItem(draftStorageKey(formId));
      window.localStorage.removeItem(pendingStorageKey(formId));
      setSubmittedState("submitted");
    } catch (err) {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        window.localStorage.setItem(pendingStorageKey(formId), JSON.stringify(payload));
        setSubmittedState("queued-offline");
      } else {
        setSubmitError(err?.message || "Failed to submit response. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleStartAnother() {
    const fresh = {
      clientResponseId: createId("pub-resp"),
      respondentEmail: "",
      answers: {},
      currentSectionIndex: 0,
    };
    window.localStorage.removeItem(draftStorageKey(formId));
    window.localStorage.removeItem(pendingStorageKey(formId));
    setDraft(fresh);
    setErrors({});
    setSubmitError("");
    setSubmittedState(null);
  }

  const themeColor = form.settings?.themeColor || "#2f6f5e";
  const publicThemeStyle = {
    "--accent": themeColor,
    "--accent-hover": `color-mix(in srgb, ${themeColor} 86%, #000)`,
    "--accent-soft": `color-mix(in srgb, ${themeColor} 12%, transparent)`,
    "--accent-border": `color-mix(in srgb, ${themeColor} 36%, transparent)`,
  };

  if (submittedState) {
    const queuedOffline = submittedState === "queued-offline";
    return (
      <main
        className="ff-public-shell"
        style={publicThemeStyle}
      >
        <Card style={{ padding: 28, maxWidth: 680, margin: "0 auto" }}>
          <div className="ff-row" style={{ gap: 8, marginBottom: 12 }}>
            <Badge tone={queuedOffline ? "warn" : "success"}>
              {queuedOffline ? <IconOffline /> : <IconCheck />}{" "}
              {queuedOffline ? "Saved Offline · Queued" : "Response Submitted"}
            </Badge>
          </div>
          <h1 style={{ margin: "0 0 8px", fontSize: 22 }}>
            Thank you for completing {form.title || "this form"}
          </h1>
          <p style={{ margin: "0 0 18px", color: "var(--text-secondary)" }}>
            {queuedOffline
              ? "You are currently offline. Keep this tab open and it will submit automatically as soon as your connection returns."
              : "Your response has been recorded and is now visible in the form owner's dashboard."}
          </p>
          <div className="ff-row">
            <Button variant="primary" onClick={handleStartAnother}>
              Submit another response
            </Button>
          </div>
        </Card>
      </main>
    );
  }

  return (
    <main
      className="ff-public-shell"
      style={publicThemeStyle}
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        style={{ maxWidth: 720, margin: "0 auto" }}
      >
        <div className="ff-row-between" style={{ marginBottom: 12 }}>
          <div className="ff-row" style={{ gap: 8 }}>
            <span className="ff-brand-mark" aria-hidden="true">
              F
            </span>
            <span style={{ fontWeight: 600, fontSize: 14 }}>FormFlow</span>
          </div>
          {!isOnline && (
            <Badge tone="warn">
              <IconOffline /> Offline · Draft saved on device
            </Badge>
          )}
        </div>

        <Card
          style={{
            padding: 22,
            marginBottom: 14,
            borderTop: "4px solid var(--accent)",
          }}
        >
          <h1 style={{ margin: "0 0 6px", fontSize: 24 }}>
            {form.title || "Untitled Form"}
          </h1>
          {form.description && (
            <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14 }}>
              {form.description}
            </p>
          )}

          {form.settings?.showProgressBar && (
            <div style={{ marginTop: 16 }}>
              <div
                className="ff-row-between"
                style={{
                  fontSize: 12,
                  color: "var(--text-muted)",
                  marginBottom: 6,
                }}
              >
                <span>
                  Section {sectionIndex + 1} of {totalSections}:{" "}
                  {currentSection?.title}
                </span>
                <span>{progressPct}%</span>
              </div>
              <div className="ff-progress-track">
                <div
                  className="ff-progress-fill"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}
        </Card>

        {currentSection?.description && (
          <Card style={{ padding: 14, marginBottom: 14 }}>
            <div style={{ fontWeight: 600, fontSize: 15 }}>
              {currentSection.title}
            </div>
            <div
              style={{
                fontSize: 13.5,
                color: "var(--text-secondary)",
                marginTop: 4,
              }}
            >
              {currentSection.description}
            </div>
          </Card>
        )}

        <div className="ff-stack">
          {sectionIndex === 0 && form.settings?.collectEmail && (
            <Card data-question-id="__email" style={{ padding: 18 }}>
              <label htmlFor="public-respondent-email" className="ff-field-label">
                Your email address <span style={{ color: "var(--status-danger)" }}>*</span>
              </label>
              <Input
                id="public-respondent-email"
                type="email"
                value={draft.respondentEmail || ""}
                onChange={(e) => updateDraft({ respondentEmail: e.target.value })}
                placeholder="you@example.com"
              />
              {errors.__email && (
                <div
                  style={{
                    color: "var(--status-danger)",
                    fontSize: 12.5,
                    marginTop: 6,
                  }}
                >
                  {errors.__email}
                </div>
              )}
            </Card>
          )}

          {sectionQuestions.map((question) => (
            <Card key={question.id} style={{ padding: 18 }}>
              <QuestionField
                question={question}
                value={draft.answers?.[question.id]}
                error={errors[question.id]}
                onChange={(val) =>
                  updateDraft((prev) => ({
                    ...prev,
                    answers: { ...(prev.answers || {}), [question.id]: val },
                  }))
                }
              />
            </Card>
          ))}
        </div>

        {submitError && (
          <Card
            style={{
              padding: 12,
              marginTop: 14,
              borderColor: "var(--status-danger)",
              color: "var(--status-danger)",
              fontSize: 13.5,
            }}
          >
            {submitError}
          </Card>
        )}

        {Object.values(errors).some(Boolean) && (
          <div className="ff-field-error" role="alert" style={{ marginTop: 12 }}>
            Please fill the highlighted required field(s) above before continuing.
          </div>
        )}

        <div className="ff-respond-actions" style={{ marginTop: 18 }}>
          <div>
            {sectionIndex > 0 && (
              <Button type="button" onClick={handlePrevSection}>
                Previous section
              </Button>
            )}
          </div>
          <div className="ff-row">
            {sectionIndex < totalSections - 1 ? (
              <Button
                key="public-next-section-btn"
                type="button"
                variant="primary"
                onClick={handleNextSection}
              >
                Next section
              </Button>
            ) : (
              <Button
                key="public-submit-response-btn"
                type="submit"
                variant="primary"
                disabled={submitting}
              >
                {submitting ? "Submitting…" : "Submit response"}
              </Button>
            )}
          </div>
        </div>
      </form>
    </main>
  );
}
