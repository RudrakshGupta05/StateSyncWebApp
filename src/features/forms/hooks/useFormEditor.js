import { useCallback, useEffect, useRef, useState } from "react";
import { useConvexAuth, useQuery } from "convex/react";
import {
  deleteLocalForm,
  getLocalForm,
  listQueuedOperations,
  putQueuedOperation,
  saveLocalForm,
} from "../../../shared/storage/indexedDb";
import {
  computeFormChangedFields,
  pickFormSnapshot,
  stableEqual,
} from "../../../shared/sync/fieldMerge";
import {
  enqueueSyncOperation,
  isLocalOnlyId,
  isQueuedOperationInFlight,
  resolveCloudId,
} from "../../../shared/sync/syncQueue";
import { formsApi } from "../api/formsApi";

export function useFormEditor({
  ownerId,
  formIdParam,
  onFlush,
  onStatusChange,
  onCheckpointSave,
}) {
  const { isAuthenticated } = useConvexAuth();
  const [form, setForm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [historyState, setHistoryState] = useState({
    formKey: null,
    canUndo: false,
    canRedo: false,
  });
  const saveTimerRef = useRef(null);
  const formRef = useRef(null);
  const lastEditAtRef = useRef(0);
  const undoStackRef = useRef([]);
  const redoStackRef = useRef([]);
  const historyMetaRef = useRef({
    formKey: null,
    lastPushedAt: 0,
    lastGroup: null,
  });

  useEffect(() => {
    formRef.current = form;
  }, [form]);

  const resolvedId = resolveCloudId(formIdParam);
  const canQueryCloud =
    Boolean(ownerId) &&
    isAuthenticated &&
    Boolean(resolvedId) &&
    !isLocalOnlyId(resolvedId);

  const cloudForm = useQuery(
    formsApi.getFormQuery,
    canQueryCloud ? { formId: resolvedId } : "skip",
  );

  const loadLocal = useCallback(async (force = false) => {
    if (!formIdParam) return;
    const latestId = resolveCloudId(formIdParam);
    const local =
      (await getLocalForm(latestId)) || (await getLocalForm(formIdParam));
    if (local) {
      // Security: Only load local form if it belongs to the current owner
      if (local.ownerId !== ownerId) {
        setLoading(false);
        return;
      }
      if (force) {
        lastEditAtRef.current = 0;
        if (saveTimerRef.current) {
          clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
      }
      setForm((prev) => {
        const localIsOlderThanTyping =
          !force && prev && saveTimerRef.current !== null;
        if (localIsOlderThanTyping) {
          return {
            ...prev,
            _id: local._id || prev._id,
            localId: local.localId || prev.localId,
            revision: local.revision,
            cloudRevision: local.cloudRevision,
          };
        }
        formRef.current = local;
        return local;
      });
      setLoading(false);
    }
  }, [formIdParam, ownerId]);

  useEffect(() => {
    if (!formIdParam) return;
    let cancelled = false;
    Promise.all([getLocalForm(resolvedId), getLocalForm(formIdParam)]).then(
      ([byResolved, byRaw]) => {
        const local = byResolved || byRaw;
        if (cancelled) return;
        // Security: Only load local form if it belongs to the current owner
        if (local && local.ownerId === ownerId) {
          setForm(local);
          setLoading(false);
        } else if (!canQueryCloud) {
          setLoading(false);
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [canQueryCloud, formIdParam, resolvedId, ownerId]);

  // Sync cloud version down when there are no pending local changes
  useEffect(() => {
    if (!ownerId || cloudForm === undefined) return;
    let cancelled = false;

    async function syncDown() {
      if (cloudForm === null) {
        if (!cancelled) setLoading(false);
        return;
      }
      const [local, queue] = await Promise.all([
        getLocalForm(cloudForm._id),
        listQueuedOperations(ownerId),
      ]);
      const hasPending =
        local?.dirty ||
        queue.some(
          (op) =>
            resolveCloudId(op.convexId || op.entityLocalId) === cloudForm._id,
        );

      if (!hasPending) {
        const record = {
          ...cloudForm,
          localId: cloudForm._id,
          ownerId,
          cloudRevision: cloudForm.revision,
          baseSnapshot: pickFormSnapshot(cloudForm),
          dirty: false,
          syncStatus: "synced",
        };
        await saveLocalForm(record);
        if (!cancelled) {
          setForm((prev) => {
            if (prev && saveTimerRef.current !== null) {
              return {
                ...prev,
                _id: record._id,
                localId: record.localId,
                revision: record.revision,
                cloudRevision: record.cloudRevision,
              };
            }
            formRef.current = record;
            return record;
          });
          setLoading(false);
        }
      } else if (!cancelled) {
        setLoading(false);
      }
    }

    syncDown();
    return () => {
      cancelled = true;
    };
  }, [cloudForm, ownerId]);

  const persistLocalAndQueue = useCallback(
    async (nextForm, { kind = "update_form", label } = {}) => {
      if (!ownerId || !nextForm) return;
      onStatusChange?.("saving-local");

      const resolved = resolveCloudId(nextForm._id || nextForm.localId);
      const hasCloudId = resolved && !isLocalOnlyId(resolved);
      const targetLocalId = hasCloudId ? resolved : nextForm.localId;

      if (hasCloudId && isLocalOnlyId(nextForm.localId)) {
        await deleteLocalForm(nextForm.localId);
      }

      const latestCached = await getLocalForm(targetLocalId);
      const effectiveBaseRevision =
        latestCached?.cloudRevision ??
        nextForm.cloudRevision ??
        nextForm.revision ??
        1;
      const baseSnapshot =
        (latestCached && !latestCached.dirty
          ? latestCached.baseSnapshot
          : null) ||
        nextForm.baseSnapshot ||
        latestCached?.baseSnapshot ||
        (latestCached && !latestCached.dirty
          ? pickFormSnapshot(latestCached)
          : null);

      const stamped = {
        ...nextForm,
        ...(hasCloudId ? { _id: resolved, localId: resolved } : {}),
        cloudRevision: effectiveBaseRevision,
        baseSnapshot: baseSnapshot || undefined,
        updatedAt: Date.now(),
        dirty: true,
        syncStatus: "saved-local",
      };
      await saveLocalForm(stamped);

      const changedFields = baseSnapshot
        ? computeFormChangedFields(baseSnapshot, stamped)
        : undefined;

      const queue = await listQueuedOperations(ownerId);
      const pendingCreate = queue.find(
        (op) =>
          op.entityType === "create_form" &&
          !isQueuedOperationInFlight(op.operationId) &&
          (op.entityLocalId === targetLocalId ||
            op.entityLocalId === nextForm.localId),
      );

      if (pendingCreate) {
        await putQueuedOperation({
          ...pendingCreate,
          payload: {
            clientId: stamped.clientId || stamped.localId,
            title: stamped.title,
            description: stamped.description,
            status: stamped.status,
            sections: stamped.sections,
            questions: stamped.questions,
            settings: stamped.settings,
          },
          updatedAt: Date.now(),
        });
      } else if (kind === "save_settings") {
        await enqueueSyncOperation({
          ownerId,
          entityType: "save_settings",
          entityLocalId: stamped.localId,
          convexId: stamped._id || resolveCloudId(stamped.localId),
          baseRevision: effectiveBaseRevision,
          payload: {
            settings: stamped.settings,
            status: stamped.status,
            changedFields,
          },
          label: label || `Updated settings for "${stamped.title}"`,
        });
      } else {
        await enqueueSyncOperation({
          ownerId,
          entityType: "update_form",
          entityLocalId: stamped.localId,
          convexId: stamped._id || resolveCloudId(stamped.localId),
          baseRevision: effectiveBaseRevision,
          payload: {
            title: stamped.title,
            description: stamped.description,
            status: stamped.status,
            sections: stamped.sections,
            questions: stamped.questions,
            settings: stamped.settings,
            changedFields,
          },
          label: label || `Edited "${stamped.title}"`,
        });
      }

      onCheckpointSave?.({
        lastSavedVersion: stamped.revision,
        lastSavedAt: stamped.updatedAt,
      });

      onStatusChange?.(navigator.onLine ? "saved-local" : "offline");
      onFlush?.();
    },
    [onCheckpointSave, onFlush, onStatusChange, ownerId],
  );

  const updateForm = useCallback(
    (updater, options = {}) => {
      const prev = formRef.current;
      if (!prev) return;
      const now = Date.now();
      lastEditAtRef.current = now;
      const baseSnapshot =
        prev.baseSnapshot || (!prev.dirty ? pickFormSnapshot(prev) : null);
      const base =
        typeof updater === "function" ? updater(prev) : { ...prev, ...updater };
      const next = {
        ...base,
        ...(baseSnapshot ? { baseSnapshot } : {}),
        updatedAt: now,
        dirty: true,
      };

      const entityKey = prev._id || prev.localId;
      const prevSnap = pickFormSnapshot(prev);
      const nextSnap = pickFormSnapshot(next);
      if (!stableEqual(prevSnap, nextSnap)) {
        if (historyMetaRef.current.formKey !== entityKey) {
          undoStackRef.current = [];
          historyMetaRef.current = {
            formKey: entityKey,
            lastPushedAt: 0,
            lastGroup: null,
          };
        }
        const groupKey =
          options.historyKey || (options.immediate ? `imm-${now}` : "typing");
        const withinBurst =
          !options.immediate &&
          historyMetaRef.current.lastGroup === groupKey &&
          now - historyMetaRef.current.lastPushedAt < 900 &&
          undoStackRef.current.length > 0;

        if (!withinBurst) {
          undoStackRef.current = [...undoStackRef.current.slice(-49), prevSnap];
          historyMetaRef.current.lastGroup = groupKey;
        }
        historyMetaRef.current.lastPushedAt = now;
        redoStackRef.current = [];
        setHistoryState({
          formKey: entityKey,
          canUndo: undoStackRef.current.length > 0,
          canRedo: false,
        });
      }

      formRef.current = next;
      setForm(next);

      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);

      if (options.immediate) {
        saveTimerRef.current = null;
        persistLocalAndQueue(next, options);
      } else {
        onStatusChange?.("saving-local");
        saveTimerRef.current = setTimeout(() => {
          saveTimerRef.current = null;
          persistLocalAndQueue(formRef.current || next, options);
        }, 220);
      }
    },
    [onStatusChange, persistLocalAndQueue],
  );

  useEffect(() => {
    function flushPendingForm() {
      if (saveTimerRef.current && formRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        persistLocalAndQueue(formRef.current);
      }
    }

    function onVisibilityChange() {
      if (document.visibilityState === "hidden") {
        flushPendingForm();
      }
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", flushPendingForm);
    window.addEventListener("beforeunload", flushPendingForm);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", flushPendingForm);
      window.removeEventListener("beforeunload", flushPendingForm);
      flushPendingForm();
    };
  }, [persistLocalAndQueue]);

  const applyHistorySnapshot = useCallback(
    (snapshot, actionLabel) => {
      const curr = formRef.current;
      if (!curr || !snapshot) return;
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const now = Date.now();
      lastEditAtRef.current = now;
      const baseSnapshot =
        curr.baseSnapshot || (!curr.dirty ? pickFormSnapshot(curr) : null);
      const next = {
        ...curr,
        title: snapshot.title,
        description: snapshot.description,
        status: snapshot.status,
        sections: snapshot.sections,
        questions: snapshot.questions,
        settings: snapshot.settings,
        ...(baseSnapshot ? { baseSnapshot } : {}),
        updatedAt: now,
        dirty: true,
      };
      formRef.current = next;
      setForm(next);
      persistLocalAndQueue(next, {
        immediate: true,
        label: actionLabel,
      });
    },
    [persistLocalAndQueue],
  );

  const undoForm = useCallback(() => {
    const curr = formRef.current;
    const entityKey = curr?._id || curr?.localId;
    if (!curr || historyMetaRef.current.formKey !== entityKey) return false;
    const prevSnapshot = undoStackRef.current.pop();
    if (!prevSnapshot) return false;
    redoStackRef.current = [
      ...redoStackRef.current.slice(-49),
      pickFormSnapshot(curr),
    ];
    historyMetaRef.current.lastGroup = null;
    historyMetaRef.current.lastPushedAt = 0;
    setHistoryState({
      formKey: entityKey,
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    });
    applyHistorySnapshot(prevSnapshot, `Undid edit in "${curr.title}"`);
    return true;
  }, [applyHistorySnapshot]);

  const redoForm = useCallback(() => {
    const curr = formRef.current;
    const entityKey = curr?._id || curr?.localId;
    if (!curr || historyMetaRef.current.formKey !== entityKey) return false;
    const nextSnapshot = redoStackRef.current.pop();
    if (!nextSnapshot) return false;
    undoStackRef.current = [
      ...undoStackRef.current.slice(-49),
      pickFormSnapshot(curr),
    ];
    historyMetaRef.current.lastGroup = null;
    historyMetaRef.current.lastPushedAt = 0;
    setHistoryState({
      formKey: entityKey,
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    });
    applyHistorySnapshot(nextSnapshot, `Redid edit in "${curr.title}"`);
    return true;
  }, [applyHistorySnapshot]);

  const currentEntityKey = form?._id || form?.localId || null;
  const canUndo =
    Boolean(currentEntityKey) &&
    historyState.formKey === currentEntityKey &&
    historyState.canUndo;
  const canRedo =
    Boolean(currentEntityKey) &&
    historyState.formKey === currentEntityKey &&
    historyState.canRedo;

  return {
    form,
    loading,
    updateForm,
    undoForm,
    redoForm,
    canUndo,
    canRedo,
    reloadForm: loadLocal,
  };
}
