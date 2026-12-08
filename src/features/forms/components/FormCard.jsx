import { isLocalOnlyId } from "../../../shared/sync/syncQueue";
import Badge from "../../../shared/ui/Badge";
import Button from "../../../shared/ui/Button";
import Card from "../../../shared/ui/Card";
import { IconShare, IconTrash } from "../../../shared/ui/Icons";
import { formatTimestamp } from "../model/formSchema";

export default function FormCard({
  form,
  submissionCount = 0,
  isActiveResume,
  onOpen,
  onNavigateMode,
  onCopyShareLink,
  onDelete,
}) {
  const isPublished = form.status === "published";
  const formId = form._id || form.localId;

  return (
    <Card
      selectable
      selected={isActiveResume}
      style={{ padding: 18, display: "flex", flexDirection: "column", gap: 12 }}
      onClick={() => onOpen(formId)}
    >
      <div className="ff-row-between">
        <div className="ff-row" style={{ gap: 6 }}>
          <span
            aria-hidden="true"
            style={{
              width: 10,
              height: 10,
              borderRadius: "50%",
              background: form.settings?.themeColor || "var(--accent)",
            }}
          />
          <Badge tone={isPublished ? "success" : "neutral"}>
            {isPublished ? "Published" : "Draft"}
          </Badge>
        </div>
        <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
          {formatTimestamp(form.updatedAt)}
        </span>
      </div>

      <div>
        <h3 style={{ margin: "0 0 4px", fontSize: 16, fontWeight: 600 }}>
          {form.title || "Untitled Form"}
        </h3>
        <p
          style={{
            margin: 0,
            fontSize: 13,
            color: "var(--text-secondary)",
            display: "-webkit-box",
            WebkitLineClamp: 2,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
          }}
        >
          {form.description || "No description yet."}
        </p>
      </div>

      <div
        className="ff-row-between"
        style={{
          fontSize: 12,
          color: "var(--text-muted)",
          paddingTop: 8,
          borderTop: "1px solid var(--border-subtle)",
        }}
      >
        <span>
          {form.sections?.length || 1} section
          {(form.sections?.length || 1) === 1 ? "" : "s"} ·{" "}
          {form.questions?.length || 0} question
          {(form.questions?.length || 0) === 1 ? "" : "s"}
        </span>
        <span style={{ fontWeight: 600, color: submissionCount > 0 ? "var(--accent)" : "var(--text-muted)" }}>
          {submissionCount} response{submissionCount === 1 ? "" : "s"}
        </span>
      </div>

      <div
        className="ff-row-between"
        style={{ gap: 6, flexWrap: "wrap" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ff-row" style={{ gap: 6 }}>
          <Button size="sm" variant="primary" onClick={() => onNavigateMode(formId, "edit")}>
            Edit
          </Button>
          <Button size="sm" onClick={() => onNavigateMode(formId, "respond")}>
            Respond
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onNavigateMode(formId, "responses")}>
            Responses{submissionCount > 0 ? ` (${submissionCount})` : ""}
          </Button>
          {isPublished && !isLocalOnlyId(formId) && onCopyShareLink && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onCopyShareLink(form)}
              title="Copy public form link"
            >
              <IconShare /> Share
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => onNavigateMode(formId, "settings")}>
            Settings
          </Button>
        </div>
        {onDelete && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => onDelete(form)}
            aria-label={`Delete ${form.title || "Untitled Form"}`}
            title="Delete form"
          >
            <IconTrash />
          </Button>
        )}
      </div>
    </Card>
  );
}

