import { buildPublicShareUrl } from "../../../app/routes";
import { isLocalOnlyId } from "../../../shared/sync/syncQueue";
import Badge from "../../../shared/ui/Badge";
import Button from "../../../shared/ui/Button";
import Card from "../../../shared/ui/Card";
import { IconShare, IconTrash } from "../../../shared/ui/Icons";
import { Input } from "../../../shared/ui/Input";
import FormSettingsPanel from "../components/FormSettingsPanel";

export default function FormSettingsPage({
  form,
  loading,
  onUpdateForm,
  onCopyShareLink,
  onDeleteForm,
  onNavigateMode,
}) {
  if (loading && !form) {
    return <Card style={{ padding: 28 }}>Loading settings…</Card>;
  }

  if (!form) {
    return (
      <Card style={{ padding: 28 }}>
        <p style={{ marginBottom: 12 }}>Form not found.</p>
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
          <h1 className="ff-page-title">Form Settings</h1>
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

      <Card style={{ padding: 20, marginBottom: 18, maxWidth: 680 }}>
        <div className="ff-row-between" style={{ marginBottom: 8 }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>Shareable Public Link</h2>
          <Badge tone={form.status === "published" ? "success" : "neutral"}>
            {form.status === "published" ? "Live" : "Draft only"}
          </Badge>
        </div>
        {form.status === "published" && !isLocalOnlyId(formId) ? (
          <div className="ff-stack" style={{ gap: 10 }}>
            <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>
              Anyone with this link can fill and submit responses without signing in.
              Submissions appear live in Dashboard and Responses.
            </p>
            <div className="ff-row" style={{ flexWrap: "wrap" }}>
              <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                <Input
                  readOnly
                  value={buildPublicShareUrl(formId)}
                  aria-label="Shareable public link"
                  onClick={(e) => e.target.select()}
                />
              </div>
              {onCopyShareLink && (
                <Button variant="primary" onClick={() => onCopyShareLink(form)}>
                  <IconShare /> Copy link
                </Button>
              )}
            </div>
          </div>
        ) : (
          <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>
            Publish this form (and wait for it to sync) to generate a shareable public link.
          </p>
        )}
      </Card>

      <FormSettingsPanel
        form={form}
        onUpdateSettings={(nextSettings) =>
          onUpdateForm(
            { settings: nextSettings },
            {
              immediate: true,
              kind: "save_settings",
              label: `Updated settings for "${form.title}"`,
            },
          )
        }
        onToggleStatus={(nextStatus) =>
          onUpdateForm(
            { status: nextStatus },
            {
              immediate: true,
              kind: "save_settings",
              label: `Marked "${form.title}" as ${nextStatus}`,
            },
          )
        }
      />

      {onDeleteForm && (
        <Card
          style={{
            padding: 20,
            marginTop: 18,
            maxWidth: 680,
            borderColor: "rgba(180, 54, 54, 0.25)",
          }}
        >
          <div className="ff-row-between">
            <div>
              <h2 style={{ margin: "0 0 4px", fontSize: 16, color: "var(--status-danger)" }}>
                Delete form
              </h2>
              <p style={{ margin: 0, fontSize: 13, color: "var(--text-secondary)" }}>
                Permanently remove this form and its saved responses locally and in Convex.
              </p>
            </div>
            <Button variant="danger" onClick={() => onDeleteForm(form)}>
              <IconTrash /> Delete form
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

