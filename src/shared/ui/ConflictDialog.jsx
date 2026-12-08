import { formatFieldKeysForDisplay } from "../sync/fieldMerge";
import Badge from "./Badge";
import Button from "./Button";

function summarizeSnapshot(conflict) {
  const { entityType, localSnapshot, serverVersion } = conflict;
  if (entityType === "form") {
    return {
      local: {
        title: localSnapshot?.title || "Untitled Form",
        status: localSnapshot?.status || "draft",
        questions: localSnapshot?.questions?.length ?? 0,
        sections: localSnapshot?.sections?.length ?? 1,
        theme: localSnapshot?.settings?.themeColor || "default",
      },
      cloud: {
        title: serverVersion?.title || "Untitled Form",
        status: serverVersion?.status || "draft",
        questions: serverVersion?.questions?.length ?? 0,
        sections: serverVersion?.sections?.length ?? 1,
        theme: serverVersion?.settings?.themeColor || "default",
      },
    };
  }

  return {
    local: {
      answersCount: Object.keys(localSnapshot?.answers || {}).length,
      sectionIndex: (localSnapshot?.currentSectionIndex ?? 0) + 1,
      status: localSnapshot?.status || "draft",
    },
    cloud: {
      answersCount: Object.keys(serverVersion?.answers || {}).length,
      sectionIndex: (serverVersion?.currentSectionIndex ?? 0) + 1,
      status: serverVersion?.status || "draft",
    },
  };
}

export default function ConflictDialog({ conflict, resolving, onResolve }) {
  if (!conflict) return null;
  const summary = summarizeSnapshot(conflict);
  const conflictFieldLabels = formatFieldKeysForDisplay(
    conflict.conflictingFields,
    conflict.serverVersion || conflict.localSnapshot,
  );

  return (
    <div
      className="ff-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="conflict-dialog-title"
    >
      <div className="ff-modal">
        <div className="ff-row-between">
          <div>
            <Badge tone="danger">Sync Conflict Detected</Badge>
            <h2
              id="conflict-dialog-title"
              style={{ margin: "10px 0 4px", fontSize: 19 }}
            >
              Cloud copy changed while this device edited offline
            </h2>
            <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 13.5 }}>
              This device based its edits on revision v{conflict.baseRevision}, but
              Convex is already at revision v{conflict.serverRevision}. Neither
              version has been overwritten.
            </p>
            {conflictFieldLabels.length > 0 && (
              <div style={{ marginTop: 10, display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: "var(--text-secondary)" }}>
                  Overlapping edit{conflictFieldLabels.length > 1 ? "s" : ""}:
                </span>
                {conflictFieldLabels.map((label) => (
                  <Badge key={label} tone="warn">
                    {label}
                  </Badge>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="ff-conflict-grid">
          <div className="ff-conflict-pane">
            <div className="ff-row-between" style={{ marginBottom: 8 }}>
              <strong>This device</strong>
              <Badge tone="warn">Base v{conflict.baseRevision}</Badge>
            </div>
            {conflict.entityType === "form" ? (
              <div className="ff-stack" style={{ gap: 4 }}>
                <div>Title: <strong>{summary.local.title}</strong></div>
                <div>Status: {summary.local.status}</div>
                <div>
                  Structure: {summary.local.sections} sections,{" "}
                  {summary.local.questions} questions
                </div>
              </div>
            ) : (
              <div className="ff-stack" style={{ gap: 4 }}>
                <div>Answered fields: {summary.local.answersCount}</div>
                <div>Section: {summary.local.sectionIndex}</div>
                <div>Status: {summary.local.status}</div>
              </div>
            )}
          </div>

          <div className="ff-conflict-pane">
            <div className="ff-row-between" style={{ marginBottom: 8 }}>
              <strong>Cloud (Convex)</strong>
              <Badge tone="info">Rev v{conflict.serverRevision}</Badge>
            </div>
            {conflict.entityType === "form" ? (
              <div className="ff-stack" style={{ gap: 4 }}>
                <div>Title: <strong>{summary.cloud.title}</strong></div>
                <div>Status: {summary.cloud.status}</div>
                <div>
                  Structure: {summary.cloud.sections} sections,{" "}
                  {summary.cloud.questions} questions
                </div>
              </div>
            ) : (
              <div className="ff-stack" style={{ gap: 4 }}>
                <div>Answered fields: {summary.cloud.answersCount}</div>
                <div>Section: {summary.cloud.sectionIndex}</div>
                <div>Status: {summary.cloud.status}</div>
              </div>
            )}
          </div>
        </div>

        <div className="ff-row-between" style={{ marginTop: 16 }}>
          <Button
            disabled={resolving}
            onClick={() => onResolve("use-cloud")}
          >
            Use the cloud version
          </Button>
          <div className="ff-row">
            <Button
              disabled={resolving}
              onClick={() => onResolve("save-both")}
            >
              Save both as separate copies
            </Button>
            <Button
              variant="primary"
              disabled={resolving}
              onClick={() => onResolve("keep-local")}
            >
              Keep this device&apos;s version
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

