import { useCallback, useEffect, useRef, useState } from "react";
import { useConvexAuth, useQuery } from "convex/react";
import {
  deleteLocalResponse,
  getLocalResponse,
  listLocalResponses,
  listQueuedOperations,
  putQueuedOperation,
  saveLocalResponse,
} from "../../../shared/storage/indexedDb";
import {
  computeResponseChangedFields,
  pickResponseSnapshot,
} from "../../../shared/sync/fieldMerge";
import {
  createId,
  enqueueSyncOperation,
  isLocalOnlyId,
  isQueuedOperationInFlight,
  resolveCloudId,
} from "../../../shared/sync/syncQueue";
import { responsesApi } from "../api/responsesApi";

function createBlankResponse(ownerId, form) {
  const localId = createId("local-resp");
  return {
    localId,
    clientResponseId: localId,
    formId: form._id || form.localId,
    formLocalId: form.localId,
    ownerId,
    respondentEmail: "",
    answers: {},
    currentSectionIndex: 0,
    activeQuestionId: form.questions?.[0]?.id || undefined,
    status: "draft",
    revision: 1,
    cloudRevision: 0,
    startedAt: Date.now(),
    updatedAt: Date.now(),
    dirty: false,
  };
}

export function useRespondentFlow({
  ownerId,
  form,
  isPreview = false,
  onFlush,
  onStatusChange,
  onCheckpointSave,
}) {
  const { isAuthenticated } = useConvexAuth();
  const [draft, setDraft] = useState(null);
  const [loading, setLoading] = useState(true);
  const saveTimerRef = useRef(null);
  const initializedKeyRef = useRef(null);
  const draftRef = useRef(null);
  const lastEditAtRef = useRef(0);
  const freshSessionRef = useRef(false);

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);

  const formKey = form?._id || form?.localId;
  const resolvedFormId = resolveCloudId(formKey);
  const canQueryCloud =
    !isPreview &&
    Boolean(ownerId) &&
    isAuthenticated &&
    Boolean(resolvedFormId) &&
    !isLocalOnlyId(resolvedFormId);

  const cloudDraft = useQuery(
    responsesApi.getActiveDraftQuery,
    canQueryCloud ? { formId: resolvedFormId } : "skip",
  );

  const loadLocalDraft = useCallback(async (force = false) => {
    if (!ownerId || !form) return;
    if (isPreview) {
      return;
    }

    const locals = (await listLocalResponses(ownerId, form.localId)).filter(
      (r) => r.source !== "public",
    );
    const localDraft =
      locals.find((r) => r.status === "draft") ||
      (!freshSessionRef.current && form.settings?.allowResponseEdits
        ? locals[0]
        : null);

    if (force) {
      lastEditAtRef.current = 0;
      freshSessionRef.current = false;
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    }

    if (
      freshSessionRef.current &&
      draftRef.current &&
      draftRef.current.status === "draft" &&
      !draftRef.current._id
    ) {
      setLoading(false);
      return;
    }

    if (localDraft) {
      // Security: Only load local draft if it belongs to the current owner
      if (localDraft.ownerId !== ownerId) {
        const fresh = createBlankResponse(ownerId, form);
        draftRef.current = fresh;
        setDraft(fresh);
        setLoading(false);
        return;
      }
      setDraft((prev) => {
        const localIsOlderThanTyping =
          !force && prev && saveTimerRef.current !== null;
        if (localIsOlderThanTyping) {
          return {
            ...prev,
            _id: localDraft._id || prev._id,
            localId: localDraft.localId || prev.localId,
            revision: localDraft.revision,
            cloudRevision: localDraft.cloudRevision,
          };
        }
        draftRef.current = localDraft;
        return localDraft;
      });
    } else {
      const fresh = createBlankResponse(ownerId, form);
      draftRef.current = fresh;
      setDraft(fresh);
    }
    setLoading(false);
  }, [form, isPreview, ownerId]);

  useEffect(() => {
    if (!ownerId || !formKey) return;
    const initKey = `${ownerId}:${formKey}:${isPreview ? "preview" : "respond"}`;
    if (initializedKeyRef.current === initKey) return;
    initializedKeyRef.current = initKey;

    let cancelled = false;
    async function init() {
      if (isPreview) {
        if (!cancelled) {
          setDraft(createBlankResponse(ownerId, form));
          setLoading(false);
        }
        return;
      }
      const locals = (await listLocalResponses(ownerId, form.localId)).filter(
        (r) => r.source !== "public",
      );
      const localDraft =
        locals.find((r) => r.status === "draft") ||
        (form.settings?.allowResponseEdits ? locals[0] : null);
      if (!cancelled) {
        // Security: Only load local draft if it belongs to the current owner
        const validDraft = localDraft && localDraft.ownerId === ownerId ? localDraft : null;
        // If no local draft exists but cloud draft exists, it will be merged via the cloudDraft effect
        setDraft(validDraft || createBlankResponse(ownerId, form));
        setLoading(false);
      }
    }
    init();
    return () => {
      cancelled = true;
    };
    // Initialize once per (ownerId, formKey, isPreview); avoid wiping preview inputs on form refresh
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formKey, isPreview, ownerId]);

  // Merge reactive cloud draft when there are no pending local changes
  useEffect(() => {
    if (isPreview || !ownerId || !form || cloudDraft === undefined) return;
    let cancelled = false;

    async function reconcile() {
      const [locals, queue] = await Promise.all([
        listLocalResponses(ownerId, form.localId),
        listQueuedOperations(ownerId),
      ]);
      const dirtyLocal = locals.find((r) => r.status === "draft" && r.dirty);
      const hasPendingResp = queue.some(
        (op) =>
          (op.entityType === "save_response_draft" ||
            op.entityType === "submit_response") &&
          resolveCloudId(op.payload?.formId || op.payload?.formLocalId) ===
            resolvedFormId,
      );

      if (dirtyLocal || hasPendingResp) {
        if (!cancelled) setLoading(false);
        return;
      }

      if (cloudDraft) {
        const record = {
          ...cloudDraft,
          localId: cloudDraft._id,
          formLocalId: form.localId,
          ownerId,
          cloudRevision: cloudDraft.revision,
          baseSnapshot: pickResponseSnapshot(cloudDraft),
          dirty: false,
        };
        await saveLocalResponse(record);
        if (!cancelled) {
          setDraft((prev) => {
            // If user is actively typing, preserve their changes
            if (prev && saveTimerRef.current !== null) {
              return {
                ...prev,
                _id: record._id,
                localId: record.localId,
                revision: record.revision,
                cloudRevision: record.cloudRevision,
              };
            }
            // Otherwise adopt the cloud draft (cross-device sync)
            // This enables Test 3.2: Cross-Device Response Continuation
            return record;
          });
          setLoading(false);
        }
      }
    }

    reconcile();
    return () => {
      cancelled = true;
    };
  }, [cloudDraft, form, isPreview, ownerId, resolvedFormId]);

  const persistDraftAndQueue = useCallback(
    async (nextDraft, { submit = false } = {}) => {
      if (isPreview || !ownerId || !form || !nextDraft) return nextDraft;
      onStatusChange?.("saving-local");

      const resolvedResp = resolveCloudId(nextDraft._id || nextDraft.localId);
      const hasCloudResp = resolvedResp && !isLocalOnlyId(resolvedResp);
      const targetRespId = hasCloudResp ? resolvedResp : nextDraft.localId;

      if (hasCloudResp && isLocalOnlyId(nextDraft.localId)) {
        await deleteLocalResponse(nextDraft.localId);
      }

      const latestCached = await getLocalResponse(targetRespId);
      const effectiveBaseRevision =
        latestCached?.cloudRevision ??
        nextDraft.cloudRevision ??
        nextDraft.revision ??
        0;
      const baseSnapshot =
        nextDraft.baseSnapshot ||
        latestCached?.baseSnapshot ||
        (latestCached && !latestCached.dirty
          ? pickResponseSnapshot(latestCached)
          : null);

      const stamped = {
        ...nextDraft,
        ...(hasCloudResp ? { _id: resolvedResp, localId: resolvedResp } : {}),
        cloudRevision: effectiveBaseRevision,
        baseSnapshot: baseSnapshot || undefined,
        status: submit ? "submitted" : nextDraft.status || "draft",
        submittedAt: submit ? Date.now() : nextDraft.submittedAt,
        updatedAt: Date.now(),
        dirty: true,
      };
      await saveLocalResponse(stamped);

      const changedFields = baseSnapshot
        ? computeResponseChangedFields(baseSnapshot, stamped)
        : undefined;

      const queue = await listQueuedOperations(ownerId);
      const pendingDraftOp =
        !submit &&
        queue.find(
          (op) =>
            op.entityType === "save_response_draft" &&
            !isQueuedOperationInFlight(op.operationId) &&
            (op.entityLocalId === stamped.localId ||
              op.entityLocalId === nextDraft.localId),
        );

      const payload = {
        formId: resolvedFormId || form.localId,
        formLocalId: form.localId,
        clientResponseId: stamped.clientResponseId || stamped.localId,
        respondentEmail: stamped.respondentEmail || undefined,
        answers: stamped.answers || {},
        currentSectionIndex: stamped.currentSectionIndex ?? 0,
        activeQuestionId: stamped.activeQuestionId || undefined,
        changedFields,
      };

      if (pendingDraftOp) {
        await putQueuedOperation({
          ...pendingDraftOp,
          payload,
          updatedAt: Date.now(),
        });
      } else {
        await enqueueSyncOperation({
          ownerId,
          entityType: submit ? "submit_response" : "save_response_draft",
          entityLocalId: stamped.localId,
          convexId: stamped._id || resolveCloudId(stamped.localId),
          baseRevision: effectiveBaseRevision,
          payload,
          label: submit
            ? `Submitted response for "${form.title}"`
            : `Saved response draft for "${form.title}"`,
        });
      }

      const activeSec = form.sections?.[stamped.currentSectionIndex];
      onCheckpointSave?.({
        activeResponseId: stamped._id || undefined,
        currentSectionIndex: stamped.currentSectionIndex,
        currentSectionId: activeSec?.id,
        activeQuestionId: stamped.activeQuestionId,
        lastSavedVersion: stamped.revision,
        lastSavedAt: stamped.updatedAt,
      });

      onStatusChange?.(navigator.onLine ? "saved-local" : "offline");
      onFlush?.();
      return stamped;
    },
    [
      form,
      isPreview,
      onCheckpointSave,
      onFlush,
      onStatusChange,
      ownerId,
      resolvedFormId,
    ],
  );

  const updateDraft = useCallback(
    (updater, options = {}) => {
      const prev = draftRef.current;
      if (!prev) return;
      const now = Date.now();
      lastEditAtRef.current = now;
      const baseSnapshot =
        prev.baseSnapshot || (!prev.dirty ? pickResponseSnapshot(prev) : null);
      const base =
        typeof updater === "function" ? updater(prev) : { ...prev, ...updater };
      const next = {
        ...base,
        ...(baseSnapshot ? { baseSnapshot } : {}),
        updatedAt: now,
        dirty: !isPreview,
      };
      draftRef.current = next;
      setDraft(next);

      if (isPreview) {
        return;
      }
      freshSessionRef.current = false;

      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);

      if (options.immediate) {
        saveTimerRef.current = null;
        persistDraftAndQueue(next, { submit: options.submit });
      } else {
        onStatusChange?.("saving-local");
        saveTimerRef.current = setTimeout(() => {
          saveTimerRef.current = null;
          persistDraftAndQueue(draftRef.current || next, { submit: false });
        }, 220);
      }
    },
    [isPreview, onStatusChange, persistDraftAndQueue],
  );

  const startFreshResponse = useCallback(() => {
    if (!ownerId || !form) return;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    freshSessionRef.current = true;
    lastEditAtRef.current = Date.now();
    const fresh = createBlankResponse(ownerId, form);
    draftRef.current = fresh;
    setDraft(fresh);
  }, [form, ownerId]);

  useEffect(() => {
    function flushPendingDraft() {
      if (!isPreview && saveTimerRef.current && draftRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        persistDraftAndQueue(draftRef.current, { submit: false });
      }
    }

    function onVisibilityChange() {
      if (document.visibilityState === "hidden") {
        flushPendingDraft();
      }
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", flushPendingDraft);
    window.addEventListener("beforeunload", flushPendingDraft);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", flushPendingDraft);
      window.removeEventListener("beforeunload", flushPendingDraft);
      flushPendingDraft();
    };
  }, [isPreview, persistDraftAndQueue]);

  return {
    draft,
    loading,
    updateDraft,
    submitNow: (finalDraft) =>
      persistDraftAndQueue(finalDraft || draft, { submit: true }),
    startFreshResponse,
    reloadDraft: loadLocalDraft,
  };
}
