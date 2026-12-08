import { useState } from "react";
import Badge from "../../../shared/ui/Badge";
import Button from "../../../shared/ui/Button";
import Card from "../../../shared/ui/Card";
import { IconPlus } from "../../../shared/ui/Icons";
import { Input } from "../../../shared/ui/Input";
import Tabs from "../../../shared/ui/Tabs";
import FormCard from "../components/FormCard";
import { formatTimestamp } from "../model/formSchema";

export default function DashboardPage({
  forms,
  submissionCounts = {},
  loading,
  checkpoint,
  initialSearch = "",
  initialFilter = "all",
  onCreateForm,
  onOpenForm,
  onNavigateMode,
  onCopyShareLink,
  onDeleteForm,
  onResumeCheckpoint,
  onFilterStateChange,
}) {
  const [draftSearch, setDraftSearch] = useState(null);
  const [draftFilter, setDraftFilter] = useState(null);

  const searchQuery = draftSearch ?? initialSearch;
  const statusFilter = draftFilter ?? initialFilter;

  function updateSearch(val) {
    setDraftSearch(val);
    onFilterStateChange?.({ searchQuery: val, statusFilter });
  }

  function updateStatusFilter(val) {
    setDraftFilter(val);
    onFilterStateChange?.({ searchQuery, statusFilter: val });
  }

  const filteredForms = forms.filter((f) => {
    const matchesStatus =
      statusFilter === "all" || f.status === statusFilter;
    const q = searchQuery.trim().toLowerCase();
    const matchesQuery =
      !q ||
      (f.title || "").toLowerCase().includes(q) ||
      (f.description || "").toLowerCase().includes(q);
    return matchesStatus && matchesQuery;
  });

  const draftCount = forms.filter((f) => f.status === "draft").length;
  const publishedCount = forms.filter((f) => f.status === "published").length;
  const totalSubmissions = Object.values(submissionCounts).reduce(
    (sum, n) => sum + (Number(n) || 0),
    0,
  );

  const canResumeBanner =
    checkpoint &&
    checkpoint.mode !== "dashboard" &&
    (checkpoint.activeFormId || checkpoint.activeLocalFormId);

  return (
    <div>
      <div className="ff-page-header">
        <div>
          <h1 className="ff-page-title">Forms Dashboard</h1>
          <p className="ff-page-subtitle">
            Create forms, edit offline in IndexedDB, and pick up seamlessly across devices.
          </p>
        </div>
        <Button variant="primary" onClick={onCreateForm}>
          <IconPlus /> New blank form
        </Button>
      </div>

      {canResumeBanner && (
        <Card
          selected
          style={{
            padding: 16,
            marginBottom: 18,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div>
            <div className="ff-row" style={{ gap: 8, marginBottom: 4 }}>
              <Badge tone="accent">Resume Checkpoint Available</Badge>
              <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                Last active {formatTimestamp(checkpoint.updatedAt)} · mode:{" "}
                <strong>{checkpoint.mode}</strong>
              </span>
            </div>
            <div style={{ fontSize: 13.5, color: "var(--text-secondary)" }}>
              Continue at your saved section
              {typeof checkpoint.currentSectionIndex === "number"
                ? ` (${checkpoint.currentSectionIndex + 1})`
                : ""}{" "}
              and active field.
            </div>
          </div>
          <Button variant="primary" size="sm" onClick={onResumeCheckpoint}>
            Resume where you left off
          </Button>
        </Card>
      )}

      <div className="ff-stats-grid">
        <Card style={{ padding: 14 }}>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Total forms</div>
          <div style={{ fontSize: 22, fontWeight: 650, marginTop: 4 }}>
            {forms.length}
          </div>
        </Card>
        <Card style={{ padding: 14 }}>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Drafts</div>
          <div style={{ fontSize: 22, fontWeight: 650, marginTop: 4 }}>
            {draftCount}
          </div>
        </Card>
        <Card style={{ padding: 14 }}>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Published</div>
          <div style={{ fontSize: 22, fontWeight: 650, marginTop: 4 }}>
            {publishedCount}
          </div>
        </Card>
        <Card style={{ padding: 14 }}>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
            Total submissions
          </div>
          <div style={{ fontSize: 22, fontWeight: 650, marginTop: 4 }}>
            {totalSubmissions}
          </div>
        </Card>
      </div>

      <div className="ff-dashboard-toolbar">
        <div className="ff-dashboard-search">
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => updateSearch(e.target.value)}
            placeholder="Search forms by title or description..."
            aria-label="Search forms"
          />
        </div>
        <Tabs
          activeTab={statusFilter}
          onChange={updateStatusFilter}
          tabs={[
            { id: "all", label: "All", count: forms.length },
            { id: "draft", label: "Draft", count: draftCount },
            { id: "published", label: "Published", count: publishedCount },
          ]}
        />
      </div>

      {loading ? (
        <Card style={{ padding: 28 }}>Loading cached and cloud forms…</Card>
      ) : filteredForms.length === 0 ? (
        <Card style={{ padding: 32, textAlign: "center" }}>
          <h3 style={{ margin: "0 0 6px" }}>
            {forms.length === 0 ? "No forms yet" : "No matching forms"}
          </h3>
          <p style={{ margin: "0 0 16px", color: "var(--text-secondary)" }}>
            {forms.length === 0
              ? "Create your first form to test local-first editing and cross-device StateSync."
              : "Adjust your search or status filter."}
          </p>
          {forms.length === 0 && (
            <Button variant="primary" onClick={onCreateForm}>
              <IconPlus /> Create blank form
            </Button>
          )}
        </Card>
      ) : (
        <div className="ff-grid-cards">
          {filteredForms.map((form) => {
            const fid = form._id || form.localId;
            const isResumeTarget =
              checkpoint?.activeFormId === fid ||
              checkpoint?.activeLocalFormId === fid;
            return (
              <FormCard
                key={form.localId}
                form={form}
                submissionCount={submissionCounts[fid] ?? 0}
                isActiveResume={isResumeTarget}
                onOpen={onOpenForm}
                onNavigateMode={onNavigateMode}
                onCopyShareLink={onCopyShareLink}
                onDelete={onDeleteForm}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
