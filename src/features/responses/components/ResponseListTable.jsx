import Badge from "../../../shared/ui/Badge";
import Button from "../../../shared/ui/Button";
import Card from "../../../shared/ui/Card";
import { formatTimestamp } from "../../forms/model/formSchema";

export default function ResponseListTable({
  responses,
  totalSections,
  allowEdits,
  onViewResponse,
  onResumeDraft,
}) {
  if (!responses || responses.length === 0) {
    return (
      <Card style={{ padding: 28, textAlign: "center" }}>
        <h3 style={{ margin: "0 0 6px" }}>No responses yet</h3>
        <p style={{ margin: 0, color: "var(--text-secondary)" }}>
          Open Respondent mode or share the published form link to collect responses.
        </p>
      </Card>
    );
  }

  return (
    <Card className="ff-table-wrap">
      <table className="ff-table">
        <thead>
          <tr>
            <th>Status</th>
            <th>Respondent</th>
            <th>Answered</th>
            <th>Section</th>
            <th>Updated / Submitted</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {responses.map((resp) => {
            const isSubmitted = resp.status === "submitted";
            const answeredCount = Object.values(resp.answers || {}).filter(
              (val) => {
                if (val === null || val === undefined || val === "") return false;
                if (Array.isArray(val) && val.length === 0) return false;
                return true;
              },
            ).length;

            return (
              <tr
                key={resp.localId || resp._id}
                onClick={() => onViewResponse?.(resp)}
                style={{ cursor: onViewResponse ? "pointer" : "default" }}
              >
                <td>
                  <div className="ff-row" style={{ gap: 6 }}>
                    <Badge tone={isSubmitted ? "success" : "warn"}>
                      {isSubmitted ? "Submitted" : "Draft"}
                    </Badge>
                    {resp.source === "public" && (
                      <Badge tone="accent">Shared link</Badge>
                    )}
                  </div>
                </td>
                <td>{resp.respondentEmail || "Anonymous"}</td>
                <td>{answeredCount} field{answeredCount === 1 ? "" : "s"}</td>
                <td>
                  Section {(resp.currentSectionIndex ?? 0) + 1} of{" "}
                  {Math.max(1, totalSections)}
                </td>
                <td>
                  {isSubmitted && resp.submittedAt
                    ? formatTimestamp(resp.submittedAt)
                    : formatTimestamp(resp.updatedAt)}
                </td>
                <td
                  style={{ textAlign: "right" }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="ff-row" style={{ justifyContent: "flex-end", gap: 6 }}>
                    {onViewResponse && (
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => onViewResponse(resp)}
                      >
                        View answers
                      </Button>
                    )}
                    {(!isSubmitted || allowEdits) && resp.source !== "public" && (
                      <Button size="sm" onClick={() => onResumeDraft(resp)}>
                        {isSubmitted ? "Edit response" : "Resume draft"}
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

