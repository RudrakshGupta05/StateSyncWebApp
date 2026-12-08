import { useEffect, useState } from "react";
import Badge from "../../../shared/ui/Badge";
import Button from "../../../shared/ui/Button";
import Card from "../../../shared/ui/Card";
import { IconClose } from "../../../shared/ui/Icons";
import { formatTimestamp } from "../../forms/model/formSchema";
import ResponseListTable from "../components/ResponseListTable";

function renderAnswerValue(val) {
  if (val === null || val === undefined || val === "") {
    return <span style={{ color: "var(--text-muted)", fontStyle: "italic" }}>No answer</span>;
  }
  if (Array.isArray(val)) {
    if (val.length === 0) {
      return <span style={{ color: "var(--text-muted)", fontStyle: "italic" }}>No answer</span>;
    }
    return (
      <div className="ff-row" style={{ gap: 6 }}>
        {val.map((item) => (
          <Badge key={item} tone="info">
            {item}
          </Badge>
        ))}
      </div>
    );
  }
  if (typeof val === "object" && val.name) {
    const kb = Math.max(1, Math.round((val.size || 0) / 1024));
    return (
      <span>
        {val.name} ({kb} KB)
      </span>
    );
  }
  return <span style={{ whiteSpace: "pre-wrap" }}>{String(val)}</span>;
}

export default function ResponsesPage({
  form,
  responses,
  loading,
  onNavigateMode,
}) {
  const [selectedResponseId, setSelectedResponseId] = useState(null);

  useEffect(() => {
    if (!selectedResponseId) return;
    function onKeyDown(e) {
      if (e.key === "Escape") {
        setSelectedResponseId(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedResponseId]);

  if (loading && !form) {
    return <Card style={{ padding: 28 }}>Loading responses…</Card>;
  }

  if (!form) {
    return (
      <Card style={{ padding: 28 }}>
        <p>Form not found.</p>
        <Button onClick={() => onNavigateMode(null, "dashboard")}>
          Back to Dashboard
        </Button>
      </Card>
    );
  }

  const formId = form._id || form.localId;
  const submittedCount = responses.filter((r) => r.status === "submitted").length;
  const draftCount = responses.filter((r) => r.status === "draft").length;

  const selectedIndex = selectedResponseId
    ? responses.findIndex((r) => (r._id || r.localId) === selectedResponseId)
    : -1;
  const selectedResponse =
    selectedIndex >= 0 ? responses[selectedIndex] : null;
  const sectionsById = new Map((form.sections || []).map((s) => [s.id, s]));

  return (
    <div style={{ "--accent": form.settings?.themeColor || "#2f6f5e" }}>
      <div className="ff-page-header">
        <div>
          <h1 className="ff-page-title">Responses</h1>
          <p className="ff-page-subtitle">
            {form.title || "Untitled Form"}
          </p>
        </div>
        <div className="ff-row">
          <Button onClick={() => onNavigateMode(formId, "edit")}>
            Back to editor
          </Button>
          <Button variant="primary" onClick={() => onNavigateMode(formId, "respond")}>
            Open respondent mode
          </Button>
        </div>
      </div>

      <div className="ff-stats-grid">
        <Card style={{ padding: 14 }}>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
            Total responses
          </div>
          <div style={{ fontSize: 22, fontWeight: 650, marginTop: 4 }}>
            {responses.length}
          </div>
        </Card>
        <Card style={{ padding: 14 }}>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
            Submitted
          </div>
          <div style={{ fontSize: 22, fontWeight: 650, marginTop: 4 }}>
            {submittedCount}
          </div>
        </Card>
        <Card style={{ padding: 14 }}>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
            In-progress drafts
          </div>
          <div style={{ fontSize: 22, fontWeight: 650, marginTop: 4 }}>
            {draftCount}
          </div>
        </Card>
      </div>

      <ResponseListTable
        responses={responses}
        totalSections={form.sections?.length || 1}
        allowEdits={Boolean(form.settings?.allowResponseEdits)}
        onViewResponse={(resp) => setSelectedResponseId(resp._id || resp.localId)}
        onResumeDraft={() => onNavigateMode(formId, "respond")}
      />

      {selectedResponse && (
        <div
          className="ff-drawer-backdrop"
          onClick={() => setSelectedResponseId(null)}
        >
          <div
            className="ff-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Submitted response details"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ff-row-between">
              <div className="ff-row" style={{ gap: 8 }}>
                <Badge
                  tone={selectedResponse.status === "submitted" ? "success" : "warn"}
                >
                  {selectedResponse.status === "submitted" ? "Submitted" : "Draft"}
                </Badge>
                {selectedResponse.source === "public" && (
                  <Badge tone="accent">Shared link</Badge>
                )}
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setSelectedResponseId(null)}
                aria-label="Close response details"
              >
                <IconClose />
              </Button>
            </div>

            <div>
              <h2 style={{ margin: "0 0 4px", fontSize: 18 }}>
                {selectedResponse.respondentEmail || "Anonymous Respondent"}
              </h2>
              <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                {selectedResponse.status === "submitted" && selectedResponse.submittedAt
                  ? `Submitted ${formatTimestamp(selectedResponse.submittedAt)}`
                  : `Updated ${formatTimestamp(selectedResponse.updatedAt)}`}
              </div>
            </div>

            {responses.length > 1 && (
              <div className="ff-row-between" style={{ fontSize: 12.5 }}>
                <span style={{ color: "var(--text-muted)" }}>
                  Response {selectedIndex + 1} of {responses.length}
                </span>
                <div className="ff-row" style={{ gap: 6 }}>
                  <Button
                    size="sm"
                    disabled={selectedIndex <= 0}
                    onClick={() => {
                      const prev = responses[selectedIndex - 1];
                      if (prev) setSelectedResponseId(prev._id || prev.localId);
                    }}
                  >
                    Previous
                  </Button>
                  <Button
                    size="sm"
                    disabled={selectedIndex >= responses.length - 1}
                    onClick={() => {
                      const next = responses[selectedIndex + 1];
                      if (next) setSelectedResponseId(next._id || next.localId);
                    }}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}

            <div className="ff-stack" style={{ gap: 10 }}>
              {(form.questions || []).map((q, idx) => {
                const sec = sectionsById.get(q.sectionId);
                return (
                  <div
                    key={q.id}
                    style={{
                      padding: 12,
                      borderRadius: "var(--radius-sm)",
                      border: "1px solid var(--border-subtle)",
                      background: "var(--bg-canvas)",
                    }}
                  >
                    <div
                      style={{
                        fontSize: 11.5,
                        color: "var(--text-muted)",
                        marginBottom: 4,
                      }}
                    >
                      Q{idx + 1}
                      {sec?.title ? ` · ${sec.title}` : ""}
                    </div>
                    <div style={{ fontWeight: 600, fontSize: 13.5, marginBottom: 6 }}>
                      {q.title || "Untitled question"}
                    </div>
                    <div style={{ fontSize: 14, color: "var(--text-primary)" }}>
                      {renderAnswerValue(selectedResponse.answers?.[q.id])}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

