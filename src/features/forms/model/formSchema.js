import { createId } from "../../../shared/sync/syncQueue";

export const QUESTION_TYPES = [
  { id: "short_text", label: "Short text" },
  { id: "paragraph", label: "Paragraph" },
  { id: "email", label: "Email" },
  { id: "number", label: "Number" },
  { id: "date", label: "Date" },
  { id: "dropdown", label: "Dropdown" },
  { id: "single_choice", label: "Single choice" },
  { id: "multiple_choice", label: "Multiple choice" },
  { id: "rating", label: "Rating scale" },
];

export const THEME_PALETTE = [
  { id: "sage", label: "Forest Sage", color: "#2f6f5e" },
  { id: "indigo", label: "Slate Indigo", color: "#4338ca" },
  { id: "teal", label: "Deep Teal", color: "#0f766e" },
  { id: "amber", label: "Warm Amber", color: "#b45309" },
  { id: "slate", label: "Charcoal", color: "#334155" },
];

export function hasOptions(type) {
  return (
    type === "dropdown" ||
    type === "single_choice" ||
    type === "multiple_choice"
  );
}

export function createQuestion(type = "short_text", sectionId) {
  const base = {
    id: createId("q"),
    sectionId,
    type,
    title: "Untitled question",
    description: "",
    required: false,
    placeholder: "",
  };

  if (hasOptions(type)) {
    return {
      ...base,
      options: ["Option 1", "Option 2", "Option 3"],
    };
  }

  if (type === "rating") {
    return {
      ...base,
      min: 1,
      max: 5,
      step: 1,
    };
  }

  return base;
}

export function createSection(index = 1) {
  return {
    id: createId("sec"),
    title: `Section ${index}`,
    description: "",
  };
}

export function createBlankForm(ownerId) {
  const localId = createId("local-form");
  const sec1 = createSection(1);
  sec1.title = "General information";

  return {
    localId,
    clientId: localId,
    ownerId,
    title: "Untitled Form",
    description: "Add a short introduction for respondents.",
    status: "draft",
    sections: [sec1],
    questions: [
      {
        ...createQuestion("short_text", sec1.id),
        title: "Full name",
        placeholder: "Jane Doe",
        required: true,
      },
    ],
    settings: {
      themeColor: "#2f6f5e",
      collectEmail: true,
      showProgressBar: true,
      allowResponseEdits: true,
    },
    revision: 1,
    cloudRevision: 0,
    updatedAt: Date.now(),
    dirty: true,
    syncStatus: "saved-local",
  };
}

export function formatTimestamp(ts) {
  if (!ts) return "Not saved yet";
  const diff = Date.now() - ts;
  if (diff < 15_000) return "Just now";
  if (diff < 60_000) return `${Math.floor(diff / 1000)}s ago`;
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ts));
}

