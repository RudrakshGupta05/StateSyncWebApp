/**
 * Helpers for field-level 3-way merging and per-field revision tracking in Convex.
 */

export type FieldRevisionMap = Record<string, number>;

export function stableEqual(a: unknown, b: unknown): boolean {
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
    const aObj = a as Record<string, unknown>;
    const bObj = b as Record<string, unknown>;
    const aKeys = Object.keys(aObj).filter((k) => aObj[k] !== undefined);
    const bKeys = Object.keys(bObj).filter((k) => bObj[k] !== undefined);
    if (aKeys.length !== bKeys.length) return false;
    for (const key of aKeys) {
      if (!Object.prototype.hasOwnProperty.call(bObj, key)) return false;
      if (!stableEqual(aObj[key], bObj[key])) return false;
    }
    return true;
  }
  return false;
}

export interface FormMergeShape<TSection, TQuestion, TSettings, TStatus> {
  title: string;
  description: string;
  status: TStatus;
  sections: TSection[];
  questions: TQuestion[];
  settings: TSettings;
  revision?: number;
  fieldRevisions?: FieldRevisionMap;
}

export function buildInitialFormFieldRevisions<
  TSection,
  TQuestion extends { id: string },
  TSettings,
  TStatus,
>(
  form: Pick<FormMergeShape<TSection, TQuestion, TSettings, TStatus>, "questions">,
  revision = 1,
): FieldRevisionMap {
  const map: FieldRevisionMap = {
    title: revision,
    description: revision,
    status: revision,
    settings: revision,
    sections: revision,
  };
  for (const q of form.questions) {
    map[`q:${q.id}`] = revision;
  }
  return map;
}

export function diffFormFields<
  TSection,
  TQuestion extends { id: string },
  TSettings,
  TStatus,
>(
  existing: Pick<
    FormMergeShape<TSection, TQuestion, TSettings, TStatus>,
    "title" | "description" | "status" | "sections" | "questions" | "settings"
  >,
  next: Pick<
    FormMergeShape<TSection, TQuestion, TSettings, TStatus>,
    "title" | "description" | "status" | "sections" | "questions" | "settings"
  >,
): string[] {
  const changed: string[] = [];
  if (!stableEqual(existing.title, next.title)) changed.push("title");
  if (!stableEqual(existing.description, next.description)) {
    changed.push("description");
  }
  if (!stableEqual(existing.status, next.status)) changed.push("status");
  if (!stableEqual(existing.settings, next.settings)) changed.push("settings");
  if (!stableEqual(existing.sections, next.sections)) changed.push("sections");

  const existingMap = new Map(existing.questions.map((q) => [q.id, q]));
  const nextMap = new Map(next.questions.map((q) => [q.id, q]));

  for (const [id, nextQ] of nextMap) {
    const prevQ = existingMap.get(id);
    if (!prevQ || !stableEqual(prevQ, nextQ)) {
      changed.push(`q:${id}`);
    }
  }
  for (const id of existingMap.keys()) {
    if (!nextMap.has(id)) {
      changed.push(`q:${id}`);
    }
  }

  return changed;
}

export function applyFormFieldRevisions(
  existingRevs: FieldRevisionMap | undefined,
  changedFields: string[],
  nextRevision: number,
  fallbackRevision: number,
): FieldRevisionMap {
  const nextRevs: FieldRevisionMap = existingRevs
    ? { ...existingRevs }
    : {
        title: fallbackRevision,
        description: fallbackRevision,
        status: fallbackRevision,
        settings: fallbackRevision,
        sections: fallbackRevision,
      };
  for (const key of changedFields) {
    nextRevs[key] = nextRevision;
  }
  return nextRevs;
}

export function mergeFormChanges<
  TSection,
  TQuestion extends { id: string },
  TSettings,
  TStatus,
>(
  existing: FormMergeShape<TSection, TQuestion, TSettings, TStatus> & {
    revision: number;
  },
  incoming: Pick<
    FormMergeShape<TSection, TQuestion, TSettings, TStatus>,
    "title" | "description" | "status" | "sections" | "questions" | "settings"
  >,
  baseRevision: number,
  changedFields: string[],
):
  | { ok: true; merged: typeof incoming; appliedFields: string[] }
  | { ok: false; conflictingFields: string[] } {
  const uniqueFields = Array.from(new Set(changedFields));
  const hasFieldRevs = Boolean(existing.fieldRevisions);
  const existingRevs = existing.fieldRevisions ?? {};
  const existingQuestionIds = new Set(existing.questions.map((q) => q.id));

  const conflictingFields: string[] = [];
  for (const key of uniqueFields) {
    let fieldRev: number;
    if (hasFieldRevs) {
      if (key in existingRevs) {
        fieldRev = existingRevs[key];
      } else if (key.startsWith("q:") && !existingQuestionIds.has(key.slice(2))) {
        fieldRev = 0;
      } else {
        fieldRev = existing.revision;
      }
    } else {
      fieldRev = existing.revision;
    }

    if (fieldRev > baseRevision) {
      conflictingFields.push(key);
    }
  }

  if (conflictingFields.length > 0) {
    return { ok: false, conflictingFields };
  }

  const changedSet = new Set(uniqueFields);
  const changedQuestionIds = new Set(
    uniqueFields.filter((k) => k.startsWith("q:")).map((k) => k.slice(2)),
  );
  const incomingQuestionById = new Map(incoming.questions.map((q) => [q.id, q]));

  const mergedQuestions: TQuestion[] = [];
  for (const q of existing.questions) {
    if (changedQuestionIds.has(q.id)) {
      const replacement = incomingQuestionById.get(q.id);
      if (replacement) {
        mergedQuestions.push(replacement);
      }
    } else {
      mergedQuestions.push(q);
    }
  }
  for (const q of incoming.questions) {
    if (changedQuestionIds.has(q.id) && !existingQuestionIds.has(q.id)) {
      mergedQuestions.push(q);
    }
  }

  return {
    ok: true,
    appliedFields: uniqueFields,
    merged: {
      title: changedSet.has("title") ? incoming.title : existing.title,
      description: changedSet.has("description")
        ? incoming.description
        : existing.description,
      status: changedSet.has("status") ? incoming.status : existing.status,
      settings: changedSet.has("settings") ? incoming.settings : existing.settings,
      sections: changedSet.has("sections") ? incoming.sections : existing.sections,
      questions: changedQuestionIds.size > 0 ? mergedQuestions : existing.questions,
    },
  };
}

export interface ResponseMergeShape<TAnswer> {
  respondentEmail?: string;
  answers: Record<string, TAnswer>;
  currentSectionIndex: number;
  activeQuestionId?: string;
  status: "draft" | "submitted";
  revision?: number;
  fieldRevisions?: FieldRevisionMap;
}

export function buildInitialResponseFieldRevisions<TAnswer>(
  response: Pick<ResponseMergeShape<TAnswer>, "answers">,
  revision = 1,
): FieldRevisionMap {
  const map: FieldRevisionMap = {
    __email: revision,
    __section: revision,
    __status: revision,
  };
  for (const qId of Object.keys(response.answers)) {
    map[`ans:${qId}`] = revision;
  }
  return map;
}

export function diffResponseFields<TAnswer>(
  existing: Pick<
    ResponseMergeShape<TAnswer>,
    "respondentEmail" | "answers" | "currentSectionIndex" | "status"
  >,
  next: Pick<
    ResponseMergeShape<TAnswer>,
    "respondentEmail" | "answers" | "currentSectionIndex" | "status"
  >,
): string[] {
  const changed: string[] = [];
  if (!stableEqual(existing.respondentEmail ?? "", next.respondentEmail ?? "")) {
    changed.push("__email");
  }
  if (existing.currentSectionIndex !== next.currentSectionIndex) {
    changed.push("__section");
  }
  if (existing.status !== next.status) {
    changed.push("__status");
  }

  const allQuestionIds = new Set([
    ...Object.keys(existing.answers),
    ...Object.keys(next.answers),
  ]);
  for (const qId of allQuestionIds) {
    if (!stableEqual(existing.answers[qId], next.answers[qId])) {
      changed.push(`ans:${qId}`);
    }
  }
  return changed;
}

export function applyResponseFieldRevisions(
  existingRevs: FieldRevisionMap | undefined,
  changedFields: string[],
  nextRevision: number,
  fallbackRevision: number,
): FieldRevisionMap {
  const nextRevs: FieldRevisionMap = existingRevs
    ? { ...existingRevs }
    : {
        __email: fallbackRevision,
        __section: fallbackRevision,
        __status: fallbackRevision,
      };
  for (const key of changedFields) {
    nextRevs[key] = nextRevision;
  }
  return nextRevs;
}

export function mergeResponseChanges<TAnswer>(
  existing: ResponseMergeShape<TAnswer> & { revision: number },
  incoming: Pick<
    ResponseMergeShape<TAnswer>,
    | "respondentEmail"
    | "answers"
    | "currentSectionIndex"
    | "activeQuestionId"
    | "status"
  >,
  baseRevision: number,
  changedFields: string[],
):
  | {
      ok: true;
      merged: Pick<
        ResponseMergeShape<TAnswer>,
        | "respondentEmail"
        | "answers"
        | "currentSectionIndex"
        | "activeQuestionId"
        | "status"
      >;
      appliedFields: string[];
    }
  | { ok: false; conflictingFields: string[] } {
  const uniqueFields = Array.from(new Set(changedFields));
  const hasFieldRevs = Boolean(existing.fieldRevisions);
  const existingRevs = existing.fieldRevisions ?? {};

  const conflictingFields: string[] = [];
  for (const key of uniqueFields) {
    let fieldRev: number;
    if (hasFieldRevs) {
      if (key in existingRevs) {
        fieldRev = existingRevs[key];
      } else if (
        key.startsWith("ans:") &&
        !Object.prototype.hasOwnProperty.call(existing.answers, key.slice(4))
      ) {
        fieldRev = 0;
      } else {
        fieldRev = existing.revision;
      }
    } else {
      fieldRev = existing.revision;
    }

    if (fieldRev > baseRevision) {
      conflictingFields.push(key);
    }
  }

  if (conflictingFields.length > 0) {
    return { ok: false, conflictingFields };
  }

  const changedSet = new Set(uniqueFields);
  const mergedAnswers = { ...existing.answers };
  for (const key of uniqueFields) {
    if (!key.startsWith("ans:")) continue;
    const qId = key.slice(4);
    if (Object.prototype.hasOwnProperty.call(incoming.answers, qId)) {
      mergedAnswers[qId] = incoming.answers[qId];
    } else {
      delete mergedAnswers[qId];
    }
  }

  return {
    ok: true,
    appliedFields: uniqueFields,
    merged: {
      respondentEmail: changedSet.has("__email")
        ? incoming.respondentEmail
        : existing.respondentEmail,
      currentSectionIndex: changedSet.has("__section")
        ? incoming.currentSectionIndex
        : existing.currentSectionIndex,
      activeQuestionId: incoming.activeQuestionId ?? existing.activeQuestionId,
      status: changedSet.has("__status") ? incoming.status : existing.status,
      answers: mergedAnswers,
    },
  };
}
