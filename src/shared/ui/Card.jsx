export default function Card({
  children,
  selected = false,
  selectable = false,
  className = "",
  style,
  ...props
}) {
  return (
    <div
      className={`ff-card ${selectable ? "ff-card-selectable" : ""} ${selected ? "ff-card-selected" : ""} ${className}`.trim()}
      style={style}
      {...props}
    >
      {children}
    </div>
  );
}

