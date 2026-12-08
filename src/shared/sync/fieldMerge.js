/**
 * Client-side snapshot & field-level diff helpers matching `convex/lib/fieldMerge.ts`.
 * Used to send `changedFields` when updating forms or responses so non-overlapping
 * edits on different devices merge cleanly on Convex while same-field edits trigger ConflictDialog.
 */

export function stableEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    for (let i = 0; i < a.length; i += 1) {
      if (!stableEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (typeof a === "object" && typeof b === "object") {
    const aKeys = Object.keys(a).filter((k) => a[k] !== undefined);
    const bKeys = Object.keys(b).filter((k) => b[k] !== undefined);
    if (aKeys.length !== bKeys.length) return false;
    for (const key of aKeys) {
      if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
      if (!stableEqual(a[key], b[key])) return false;
    }
    return true;
  }
  return false;
}

export function pickFormSnapshot(form) {
  if (!form) return null;
  return {
    title: form.title ?? "",
    description: form.description ?? "",
    status: form.status ?? "draft",
    sections: structuredClone(form.sections || []),
    questions: structuredClone(form.questions || []),
    settings: structuredClone(form.settings || {}),
  };
}

export function computeFormChangedFields(baseSnapshot, nextForm) {
  if (!baseSnapshot || !nextForm) return [];
  const changed = [];
  if (!stableEqual(baseSnapshot.title ?? "", nextForm.title ?? "")) {
    changed.push("title");
  }
  if (!stableEqual(baseSnapshot.description ?? "", nextForm.description ?? "")) {
    changed.push("description");
  }
  if (!stableEqual(baseSnapshot.status ?? "draft", nextForm.status ?? "draft")) {
    changed.push("status");
  }
  if (!stableEqual(baseSnapshot.settings || {}, nextForm.settings || {})) {
    changed.push("settings");
  }
  if (!stableEqual(baseSnapshot.sections || [], nextForm.sections || [])) {
    changed.push("sections");
  }

  const prevQuestions = new Map(
    (baseSnapshot.questions || []).map((q) => [q.id, q]),
  );
  const nextQuestions = new Map(
    (nextForm.questions || []).map((q) => [q.id, q]),
  );

  for (const [id, q] of nextQuestions) {
    const prevQ = prevQuestions.get(id);
    if (!prevQ || !stableEqual(prevQ, q)) {
      changed.push(`q:${id}`);
    }
  }
  for (const id of prevQuestions.keys()) {
    if (!nextQuestions.has(id)) {
      changed.push(`q:${id}`);
    }
  }

  return changed;
}

export function pickResponseSnapshot(response) {
  if (!response) return null;
  return {
    respondentEmail: response.respondentEmail ?? "",
    answers: structuredClone(response.answers || {}),
    currentSectionIndex: response.currentSectionIndex ?? 0,
    status: response.status ?? "draft",
  };
}

export function computeResponseChangedFields(baseSnapshot, nextResponse) {
  if (!baseSnapshot || !nextResponse) return [];
  const changed = [];
  if (
    !stableEqual(
      baseSnapshot.respondentEmail ?? "",
      nextResponse.respondentEmail ?? "",
    )
  ) {
    changed.push("__email");
  }
  if (
    (baseSnapshot.currentSectionIndex ?? 0) !==
    (nextResponse.currentSectionIndex ?? 0)
  ) {
    changed.push("__section");
  }
  if ((baseSnapshot.status ?? "draft") !== (nextResponse.status ?? "draft")) {
    changed.push("__status");
  }

  const prevAnswers = baseSnapshot.answers || {};
  const nextAnswers = nextResponse.answers || {};
  const allQuestionIds = new Set([
    ...Object.keys(prevAnswers),
    ...Object.keys(nextAnswers),
  ]);
  for (const qId of allQuestionIds) {
    if (!stableEqual(prevAnswers[qId], nextAnswers[qId])) {
      changed.push(`ans:${qId}`);
    }
  }

  return changed;
}

export function formatFieldKeysForDisplay(fieldKeys = [], form = null) {
  if (!Array.isArray(fieldKeys) || fieldKeys.length === 0) return [];
  const questionTitleById = new Map(
    (form?.questions || []).map((q, idx) => [
      q.id,
      q.title?.trim() || `Question ${idx + 1}`,
    ]),
  );

  return fieldKeys.map((key) => {
    if (key === "title") return "Form title";
    if (key === "description") return "Form description";
    if (key === "status") return "Publish status";
    if (key === "settings") return "Form settings";
    if (key === "sections") return "Sections";
    if (key === "__email") return "Respondent email";
    if (key === "__section") return "Current section";
    if (key === "__status") return "Submission status";
    if (key.startsWith("q:")) {
      const qId = key.slice(2);
      const label = questionTitleById.get(qId);
      return label ? `Question "${label}"` : `Question (${qId})`;
    }
    if (key.startsWith("ans:")) {
      const qId = key.slice(4);
      const label = questionTitleById.get(qId);
      return label ? `Answer for "${label}"` : `Answer (${qId})`;
    }
    return key;
  });
}

