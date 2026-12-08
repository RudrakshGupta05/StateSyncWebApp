export default function ToastStack({ toasts, onDismiss }) {
  if (!toasts || toasts.length === 0) return null;

  return (
    <div className="ff-toast-stack" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className="ff-toast" role="status">
          <div>
            <div style={{ fontWeight: 600 }}>{toast.title}</div>
            {toast.description && (
              <div style={{ color: "var(--text-secondary)", fontSize: 12.5 }}>
                {toast.description}
              </div>
            )}
          </div>
          <button
            type="button"
            className="ff-btn ff-btn-ghost ff-btn-sm"
            onClick={() => onDismiss(toast.id)}
            aria-label="Dismiss notification"
          >
            Close
          </button>
        </div>
      ))}
    </div>
  );
}

