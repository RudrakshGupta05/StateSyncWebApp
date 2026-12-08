export default function Badge({
  children,
  tone = "neutral",
  className = "",
  ...rest
}) {
  const toneClass =
    tone === "success"
      ? "ff-badge-success"
      : tone === "warn"
        ? "ff-badge-warn"
        : tone === "danger"
          ? "ff-badge-danger"
          : tone === "info"
            ? "ff-badge-info"
            : tone === "accent"
              ? "ff-badge-accent"
              : "";

  return (
    <span className={`ff-badge ${toneClass} ${className}`.trim()} {...rest}>
      {children}
    </span>
  );
}

