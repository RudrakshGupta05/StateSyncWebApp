import Card from "../../../shared/ui/Card";
import Switch from "../../../shared/ui/Switch";
import { THEME_PALETTE } from "../../forms/model/formSchema";

export default function FormSettingsPanel({ form, onUpdateSettings, onToggleStatus }) {
  const settings = form.settings || {
    themeColor: "#2f6f5e",
    collectEmail: true,
    showProgressBar: true,
    allowResponseEdits: true,
  };

  return (
    <div className="ff-stack" style={{ maxWidth: 680 }}>
      <Card style={{ padding: 20 }}>
        <h2 style={{ margin: "0 0 6px", fontSize: 17 }}>Theme & appearance</h2>
        <p style={{ margin: "0 0 14px", color: "var(--text-secondary)", fontSize: 13.5 }}>
          Choose the accent color applied to buttons, progress indicators, and active states.
        </p>

        <div className="ff-row" style={{ gap: 10 }}>
          {THEME_PALETTE.map((swatch) => {
            const active = settings.themeColor === swatch.color;
            return (
              <button
                key={swatch.id}
                type="button"
                onClick={() =>
                  onUpdateSettings({ ...settings, themeColor: swatch.color })
                }
                aria-pressed={active}
                className="ff-btn"
                style={{
                  borderColor: active ? swatch.color : "var(--border-subtle)",
                  boxShadow: active ? `0 0 0 1px ${swatch.color}` : "none",
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: "50%",
                    background: swatch.color,
                  }}
                />
                {swatch.label}
              </button>
            );
          })}
        </div>
      </Card>

      <Card style={{ padding: 20 }}>
        <h2 style={{ margin: "0 0 4px", fontSize: 17 }}>Respondent behavior</h2>
        <p style={{ margin: "0 0 10px", color: "var(--text-secondary)", fontSize: 13.5 }}>
          Settings are saved as part of your form revision and synced across devices.
        </p>

        <Switch
          id="setting-collect-email"
          label="Collect respondent email"
          description="Require a valid email address at the start of the response flow."
          checked={settings.collectEmail}
          onChange={(val) =>
            onUpdateSettings({ ...settings, collectEmail: val })
          }
        />

        <Switch
          id="setting-progress-bar"
          label="Show section progress bar"
          description="Display completion progress across multi-section forms."
          checked={settings.showProgressBar}
          onChange={(val) =>
            onUpdateSettings({ ...settings, showProgressBar: val })
          }
        />

        <Switch
          id="setting-allow-edits"
          label="Allow response edits after submit"
          description="Let respondents reopen and update an already submitted response."
          checked={settings.allowResponseEdits}
          onChange={(val) =>
            onUpdateSettings({ ...settings, allowResponseEdits: val })
          }
        />

        <Switch
          id="setting-publish-status"
          label="Publish form"
          description="Mark the form as Published on the dashboard instead of Draft."
          checked={form.status === "published"}
          onChange={(val) => onToggleStatus(val ? "published" : "draft")}
        />
      </Card>
    </div>
  );
}

