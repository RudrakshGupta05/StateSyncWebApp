export default function Button({
  children,
  variant = "default",
  size = "md",
  className = "",
  type = "button",
  ...props
}) {
  const variantClass =
    variant === "primary"
      ? "ff-btn-primary"
      : variant === "ghost"
        ? "ff-btn-ghost"
        : variant === "danger"
          ? "ff-btn-danger"
          : "";
  const sizeClass = size === "sm" ? "ff-btn-sm" : "";

  return (
    <button
      type={type}
      className={`ff-btn ${variantClass} ${sizeClass} ${className}`.trim()}
      {...props}
    >
      {children}
    </button>
  );
}

