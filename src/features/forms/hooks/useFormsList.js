import { useCallback, useEffect, useState } from "react";
import { useConvexAuth, useQuery } from "convex/react";
import {
  deleteLocalForm,
  listLocalForms,
  listQueuedOperations,
  saveLocalForm,
} from "../../../shared/storage/indexedDb";
import {
  enqueueSyncOperation,
  isLocalOnlyId,
  queueDeleteForm,
  rememberCloudIdMapping,
  resolveCloudId,
} from "../../../shared/sync/syncQueue";
import { formsApi } from "../api/formsApi";
import { createBlankForm } from "../model/formSchema";
import { responsesApi } from "../../responses/api/responsesApi";

function dedupeForms(list) {
  const byKey = new Map();
  for (const item of list) {
    const mappedId = resolveCloudId(item.localId);
    const key = item._id || (mappedId && !isLocalOnlyId(mappedId) ? mappedId : null) || item.clientId || item.localId;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, item);
      continue;
    }
    // Prefer the cloud-backed record (or fresher dirty record) over stale local-form-*
    if (isLocalOnlyId(prev.localId) && !isLocalOnlyId(item.localId)) {
      byKey.set(key, item);
    } else if (!isLocalOnlyId(prev.localId) && isLocalOnlyId(item.localId)) {
      continue;
    } else if ((item.updatedAt || 0) > (prev.updatedAt || 0)) {
      byKey.set(key, item);
    }
  }
  return Array.from(byKey.values()).sort(
    (a, b) => (b.updatedAt || 0) - (a.updatedAt || 0),
  );
}

export function useFormsList({ ownerId, onFlush, onStatusChange }) {
  const { isAuthenticated } = useConvexAuth();
  const [forms, setForms] = useState([]);
  const [loading, setLoading] = useState(true);

  const cloudForms = useQuery(
    formsApi.listFormsQuery,
    ownerId && isAuthenticated ? {} : "skip",
  );

  const submissionCounts = useQuery(
    responsesApi.getSubmissionCountsQuery,
    ownerId && isAuthenticated ? {} : "skip",
  );

  const loadFromCache = useCallback(async () => {
    if (!ownerId) return;
    const cached = await listLocalForms(ownerId);
    setForms(dedupeForms(cached));
    setLoading(false);
  }, [ownerId]);

  useEffect(() => {
    if (!ownerId) return;
    let cancelled = false;
    listLocalForms(ownerId).then((cached) => {
      if (!cancelled) {
        setForms(dedupeForms(cached));
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [ownerId]);

  // Reconcile reactive Convex forms into IndexedDB cache without overwriting dirty local edits
  useEffect(() => {
    if (!ownerId || !cloudForms) return;
    let cancelled = false;

    async function reconcile() {
      const [localList, queue] = await Promise.all([
        listLocalForms(ownerId),
        listQueuedOperations(ownerId),
      ]);
      const localById = new Map(localList.map((f) => [f.localId, f]));
      const cloudIds = new Set(cloudForms.map((cf) => cf._id));
      const queuedIds = new Set(
        queue.map((op) => resolveCloudId(op.convexId || op.entityLocalId)),
      );
      const pendingDeleteIds = new Set(
        queue
          .filter((op) => op.entityType === "delete_form")
          .map((op) => resolveCloudId(op.convexId || op.entityLocalId)),
      );

      for (const cf of cloudForms) {
        if (pendingDeleteIds.has(cf._id)) {
          continue;
        }
        const existingLocal =
          localById.get(cf._id) ||
          localList.find((l) => l.clientId && l.clientId === cf.clientId);

        // If a local-form-* entry already landed on Convex, never resurrect the local-form-* key
        if (existingLocal && isLocalOnlyId(existingLocal.localId)) {
          rememberCloudIdMapping(existingLocal.localId, cf._id);
          await deleteLocalForm(existingLocal.localId);
          const hasDirtyEdits = existingLocal.dirty && queuedIds.has(cf._id);
          await saveLocalForm(
            hasDirtyEdits
              ? {
                  ...existingLocal,
                  _id: cf._id,
                  localId: cf._id,
                }
              : {
                  ...cf,
                  localId: cf._id,
                  ownerId,
                  cloudRevision: cf.revision,
                  dirty: false,
                  syncStatus: "synced",
                },
          );
          continue;
        }

        const hasPending = queuedIds.has(cf._id) || existingLocal?.dirty;

        if (!hasPending) {
          await saveLocalForm({
            ...cf,
            localId: cf._id,
            ownerId,
            cloudRevision: cf.revision,
            dirty: false,
            syncStatus: "synced",
          });
        }
      }

      // Prune synced local forms that were deleted on another device or already migrated
      for (const local of localList) {
        const mapped = resolveCloudId(local.localId);
        const alreadyMigrated =
          isLocalOnlyId(local.localId) &&
          mapped &&
          mapped !== local.localId &&
          cloudIds.has(mapped);
        const deletedElsewhere =
          !isLocalOnlyId(local.localId) &&
          !cloudIds.has(local.localId) &&
          !queuedIds.has(local.localId);

        if (alreadyMigrated || deletedElsewhere) {
          await deleteLocalForm(local.localId);
        }
      }

      if (!cancelled) {
        const merged = await listLocalForms(ownerId);
        setForms(dedupeForms(merged));
        setLoading(false);
      }
    }

    reconcile();
    return () => {
      cancelled = true;
    };
  }, [cloudForms, ownerId]);

  const createNewForm = useCallback(async () => {
    if (!ownerId) return null;
    onStatusChange?.("saving-local");
    const blank = createBlankForm(ownerId);
    await saveLocalForm(blank);

    await enqueueSyncOperation({
      ownerId,
      entityType: "create_form",
      entityLocalId: blank.localId,
      convexId: null,
      baseRevision: 0,
      payload: {
        clientId: blank.clientId,
        title: blank.title,
        description: blank.description,
        status: blank.status,
        sections: blank.sections,
        questions: blank.questions,
        settings: blank.settings,
      },
      label: `Created form "${blank.title}"`,
    });

    onStatusChange?.(navigator.onLine ? "saved-local" : "offline");
    await loadFromCache();
    onFlush?.();
    return blank;
  }, [loadFromCache, onFlush, onStatusChange, ownerId]);

  const deleteForm = useCallback(
    async (formToDelete) => {
      if (!ownerId || !formToDelete) return;
      onStatusChange?.("saving-local");
      await queueDeleteForm({ ownerId, form: formToDelete });
      onStatusChange?.(navigator.onLine ? "saved-local" : "offline");
      await loadFromCache();
      onFlush?.();
    },
    [loadFromCache, onFlush, onStatusChange, ownerId],
  );

  return {
    forms,
    submissionCounts: submissionCounts || {},
    loading,
    refreshForms: loadFromCache,
    createNewForm,
    deleteForm,
  };
}
