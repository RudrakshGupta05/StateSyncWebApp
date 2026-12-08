export default function Tabs({ tabs, activeTab, onChange }) {
  return (
    <div className="ff-tabs" role="tablist">
      {tabs.map((tab) => {
        const isActive = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            className={`ff-tab ${isActive ? "active" : ""}`}
            onClick={() => onChange(tab.id)}
          >
            {tab.label}
            {typeof tab.count === "number" && (
              <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

