export const VALID_FORM_MODES = [
  "edit",
  "preview",
  "respond",
  "settings",
  "responses",
];

/**
 * Parse hash routes like:
 *   #/dashboard
 *   #/forms/<id>/edit
 *   #/forms/<id>/respond
 *   #/forms/<id>/preview
 *   #/forms/<id>/settings
 *   #/forms/<id>/responses
 */
export function parseRoute(hashValue) {
  const raw = (hashValue || (typeof window !== "undefined" ? window.location.hash : "") || "#/dashboard")
    .replace(/^#/, "")
    .split("?")[0];

  const parts = raw.split("/").filter(Boolean);

  if ((parts[0] === "s" || parts[0] === "share") && parts[1]) {
    const formId = parts[1];
    return {
      route: `/s/${formId}`,
      mode: "public",
      formId,
    };
  }

  if (parts[0] === "forms" && parts[1]) {
    const formId = parts[1];
    const mode = VALID_FORM_MODES.includes(parts[2]) ? parts[2] : "edit";
    return {
      route: `/forms/${formId}/${mode}`,
      mode,
      formId,
    };
  }

  return {
    route: "/dashboard",
    mode: "dashboard",
    formId: null,
  };
}

export function buildRouteHash(mode, formId) {
  if (!formId || mode === "dashboard") {
    return "#/dashboard";
  }
  if (mode === "public") {
    return `#/s/${formId}`;
  }
  const safeMode = VALID_FORM_MODES.includes(mode) ? mode : "edit";
  return `#/forms/${formId}/${safeMode}`;
}

export function buildPublicShareUrl(formId) {
  if (typeof window === "undefined" || !formId) return `#/s/${formId || ""}`;
  return `${window.location.origin}${window.location.pathname}#/s/${formId}`;
}

