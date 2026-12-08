import { useCallback, useEffect, useState } from "react";
import { useConvexAuth, useQuery } from "convex/react";
import {
  listLocalResponses,
  saveLocalResponse,
} from "../../../shared/storage/indexedDb";
import {
  isLocalOnlyId,
  resolveCloudId,
} from "../../../shared/sync/syncQueue";
import { responsesApi } from "../api/responsesApi";

export function useFormResponses({ ownerId, form }) {
  const { isAuthenticated } = useConvexAuth();
  const [responses, setResponses] = useState([]);
  const [loading, setLoading] = useState(true);

  const formKey = form?._id || form?.localId;
  const resolvedFormId = resolveCloudId(formKey);
  const canQueryCloud =
    Boolean(ownerId) &&
    isAuthenticated &&
    Boolean(resolvedFormId) &&
    !isLocalOnlyId(resolvedFormId);

  const cloudResponses = useQuery(
    responsesApi.listByFormQuery,
    canQueryCloud ? { formId: resolvedFormId } : "skip",
  );

  const loadLocal = useCallback(async () => {
    if (!ownerId || !form) return;
    const rows = await listLocalResponses(ownerId, form.localId);
    setResponses(rows);
    setLoading(false);
  }, [form, ownerId]);

  useEffect(() => {
    if (!ownerId || !form) return;
    let cancelled = false;
    listLocalResponses(ownerId, form.localId).then((rows) => {
      if (!cancelled) {
        setResponses(rows);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [form, ownerId]);

  useEffect(() => {
    if (!ownerId || !form || !cloudResponses) return;
    let cancelled = false;

    async function reconcile() {
      const locals = await listLocalResponses(ownerId, form.localId);
      const localMap = new Map(locals.map((r) => [r.localId, r]));

      for (const cr of cloudResponses) {
        const existing = localMap.get(cr._id);
        if (!existing?.dirty) {
          await saveLocalResponse({
            ...cr,
            localId: cr._id,
            formLocalId: form.localId,
            ownerId,
            cloudRevision: cr.revision,
            dirty: false,
          });
        }
      }

      if (!cancelled) {
        const updated = await listLocalResponses(ownerId, form.localId);
        setResponses(updated);
        setLoading(false);
      }
    }

    reconcile();
    return () => {
      cancelled = true;
    };
  }, [cloudResponses, form, ownerId]);

  return {
    responses,
    loading,
    refreshResponses: loadLocal,
  };
}
