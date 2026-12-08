export function Input({ error, className = "", ...props }) {
  return (
    <input
      className={`ff-input ${error ? "ff-input-error" : ""} ${className}`.trim()}
      {...props}
    />
  );
}

export function Textarea({ error, className = "", ...props }) {
  return (
    <textarea
      className={`ff-textarea ${error ? "ff-input-error" : ""} ${className}`.trim()}
      {...props}
    />
  );
}

export function Select({ error, className = "", children, ...props }) {
  return (
    <select
      className={`ff-select ${error ? "ff-input-error" : ""} ${className}`.trim()}
      {...props}
    >
      {children}
    </select>
  );
}

