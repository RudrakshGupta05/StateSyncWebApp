import { useCallback, useEffect, useRef, useState } from "react";
import { useConvex, useConvexAuth, useQuery } from "convex/react";
import {
  appendActionHistory,
  listActionHistory,
  listQueuedOperations,
} from "../../../shared/storage/indexedDb";
import {
  flushSyncQueue,
  getDeviceId,
  isLocalOnlyId,
  resolveCloudId,
  resolveSyncConflict,
} from "../../../shared/sync/syncQueue";
import { resumeApi } from "../api/resumeApi";
import {
  loadDeviceResumeState,
  loadLocalCheckpoint,
  saveDeviceResumeState,
  saveLocalCheckpoint,
} from "../storage/deviceResume";

const LAST_LOCAL_CP_KEY = "formflow_last_local_checkpoint_at";

export function getLastLocalCheckpointAt(ownerId) {
  if (typeof window === "undefined" || !ownerId) return 0;
  const raw = window.localStorage.getItem(`${LAST_LOCAL_CP_KEY}:${ownerId}`);
  return raw ? Number(raw) || 0 : 0;
}

function setLastLocalCheckpointAt(ownerId, ts) {
  if (typeof window === "undefined" || !ownerId) return;
  window.localStorage.setItem(`${LAST_LOCAL_CP_KEY}:${ownerId}`, String(ts));
}

export function useResumeSync({
  ownerId,
  onToast,
  onEntitySynced,
  onConflictResolved,
}) {
  const convex = useConvex();
  const { isAuthenticated } = useConvexAuth();

  const [isOnline, setIsOnline] = useState(
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [syncStatus, setSyncStatus] = useState(
    typeof navigator !== "undefined" && !navigator.onLine
      ? "offline"
      : "synced",
  );
  const [pendingCount, setPendingCount] = useState(0);
  const [activeConflict, setActiveConflict] = useState(null);
  const [resolvingConflict, setResolvingConflict] = useState(false);
  const [actionHistory, setActionHistory] = useState([]);
  const [localCheckpoint, setLocalCheckpoint] = useState(null);
  const [deviceState, setDeviceState] = useState(null);
  const [lastLocalAt, setLastLocalAt] = useState(() =>
    getLastLocalCheckpointAt(ownerId),
  );

  const checkpointTimerRef = useRef(null);
  const deviceUiTimerRef = useRef(null);
  const retryTimerRef = useRef(null);
  const pendingDevicePatchRef = useRef({});
  const pendingCheckpointFlushRef = useRef(null);
  const flushingRef = useRef(false);
  const flushAgainRef = useRef(false);
  const localCheckpointRef = useRef(null);
  const flushNowRef = useRef(null);

  const cloudCheckpoint = useQuery(
    resumeApi.getCheckpointQuery,
    ownerId && isAuthenticated ? {} : "skip",
  );

  const refreshLocalMeta = useCallback(async () => {
    if (!ownerId) return;
    const [queue, history, localCp, devState] = await Promise.all([
      listQueuedOperations(ownerId),
      listActionHistory(ownerId, 40),
      loadLocalCheckpoint(ownerId),
      loadDeviceResumeState(ownerId),
    ]);
    setPendingCount(queue.length);
    setActionHistory(history);
    if (localCp) {
      localCheckpointRef.current = localCp;
      setLocalCheckpoint(localCp);
    }
    if (devState) setDeviceState(devState);
  }, [ownerId]);

  useEffect(() => {
    if (!ownerId) return;
    let cancelled = false;
    Promise.all([
      listQueuedOperations(ownerId),
      listActionHistory(ownerId, 40),
      loadLocalCheckpoint(ownerId),
      loadDeviceResumeState(ownerId),
    ]).then(([queue, history, localCp, devState]) => {
      if (cancelled) return;
      setPendingCount(queue.length);
      setActionHistory(history);
      if (localCp) {
        localCheckpointRef.current = localCp;
        setLocalCheckpoint(localCp);
      }
      if (devState) setDeviceState(devState);
    });
    return () => {
      cancelled = true;
    };
  }, [ownerId]);

  const flushNow = useCallback(async () => {
    if (!ownerId || !isAuthenticated) return;
    if (flushingRef.current) {
      flushAgainRef.current = true;
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setSyncStatus("offline");
      return;
    }

    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }

    flushingRef.current = true;
    flushAgainRef.current = false;
    try {
      const result = await flushSyncQueue({
        convex,
        ownerId,
        onStatusChange: (next) => setSyncStatus(next),
        onConflict: (conflict) => {
          setActiveConflict(conflict);
          onToast?.({
            title: "Sync conflict detected",
            description:
              "Choose how to reconcile your device edits with Convex.",
          });
        },
        onEntitySynced,
      });

      if (result?.processed > 0) {
        onToast?.({
          title: "Synced with Convex",
          description: `${result.processed} queued change${result.processed === 1 ? "" : "s"} uploaded.`,
        });
      }

      if (
        result?.error &&
        !result?.conflict &&
        typeof navigator !== "undefined" &&
        navigator.onLine !== false
      ) {
        retryTimerRef.current = setTimeout(() => {
          retryTimerRef.current = null;
          flushNowRef.current?.();
        }, 1500);
      }
    } finally {
      flushingRef.current = false;
      await refreshLocalMeta();
      if (flushAgainRef.current) {
        flushAgainRef.current = false;
        flushNowRef.current?.();
      }
    }
  }, [convex, isAuthenticated, onEntitySynced, onToast, ownerId, refreshLocalMeta]);

  useEffect(() => {
    flushNowRef.current = flushNow;
  }, [flushNow]);

  // Listen to browser online/offline transitions
  useEffect(() => {
    function handleOnline() {
      setIsOnline(true);
      flushNow();
    }
    function handleOffline() {
      setIsOnline(false);
      setSyncStatus("offline");
      if (ownerId) {
        appendActionHistory(ownerId, {
          kind: "offline",
          label: "Device went offline",
          detail: "Edits continue saving to IndexedDB",
        }).then(refreshLocalMeta);
      }
    }

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [flushNow, ownerId, refreshLocalMeta]);

  // Flush queued items automatically once authenticated and online
  useEffect(() => {
    if (isAuthenticated && isOnline && ownerId) {
      const timer = setTimeout(() => {
        flushNow();
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [isAuthenticated, isOnline, ownerId, flushNow]);

  const saveCheckpoint = useCallback(
    async (partial) => {
      if (!ownerId) return;
      const now = Date.now();
      const merged = {
        ...(localCheckpointRef.current || {}),
        ...partial,
        deviceId: getDeviceId(),
        updatedAt: now,
      };
      localCheckpointRef.current = merged;
      setLastLocalCheckpointAt(ownerId, now);
      setLastLocalAt(now);
      setLocalCheckpoint(merged);
      await saveLocalCheckpoint(ownerId, merged);

      const pushCloudCheckpoint = async () => {
        if (!isAuthenticated || !navigator.onLine) return;
        const resolvedFormId = merged.activeFormId
          ? resolveCloudId(merged.activeFormId)
          : merged.activeLocalFormId
            ? resolveCloudId(merged.activeLocalFormId)
            : undefined;
        const resolvedResponseId = merged.activeResponseId
          ? resolveCloudId(merged.activeResponseId)
          : undefined;

        try {
          await convex.mutation(resumeApi.saveCheckpointMutation, {
            activeFormId:
              resolvedFormId && !isLocalOnlyId(resolvedFormId)
                ? resolvedFormId
                : undefined,
            activeLocalFormId: merged.activeLocalFormId || undefined,
            activeResponseId:
              resolvedResponseId && !isLocalOnlyId(resolvedResponseId)
                ? resolvedResponseId
                : undefined,
            route: merged.route || "/dashboard",
            mode: merged.mode || "dashboard",
            currentSectionId: merged.currentSectionId || undefined,
            currentSectionIndex:
              typeof merged.currentSectionIndex === "number"
                ? merged.currentSectionIndex
                : undefined,
            activeQuestionId: merged.activeQuestionId || undefined,
            activeFieldKey: merged.activeFieldKey || undefined,
            selectedFieldId: merged.selectedFieldId || undefined,
            openEditorPanel: merged.openEditorPanel || undefined,
            searchQuery: merged.searchQuery || undefined,
            statusFilter: merged.statusFilter || undefined,
            activeTab: merged.activeTab || undefined,
            lastSavedVersion:
              typeof merged.lastSavedVersion === "number"
                ? merged.lastSavedVersion
                : undefined,
            lastSavedAt:
              typeof merged.lastSavedAt === "number"
                ? merged.lastSavedAt
                : undefined,
            deviceId: getDeviceId(),
          });
        } catch {
          // Offline or un-synced local IDs remain safe in IndexedDB
        }
      };

      pendingCheckpointFlushRef.current = pushCloudCheckpoint;
      if (checkpointTimerRef.current) {
        clearTimeout(checkpointTimerRef.current);
      }

      checkpointTimerRef.current = setTimeout(() => {
        checkpointTimerRef.current = null;
        pendingCheckpointFlushRef.current = null;
        pushCloudCheckpoint();
      }, 220);
    },
    [convex, isAuthenticated, ownerId],
  );

  useEffect(() => {
    function flushPendingResumeOnHide() {
      if (deviceUiTimerRef.current && ownerId) {
        clearTimeout(deviceUiTimerRef.current);
        deviceUiTimerRef.current = null;
        const mergedPatch = pendingDevicePatchRef.current;
        pendingDevicePatchRef.current = {};
        if (Object.keys(mergedPatch).length > 0) {
          saveDeviceResumeState(ownerId, mergedPatch);
        }
      }
      if (checkpointTimerRef.current && pendingCheckpointFlushRef.current) {
        clearTimeout(checkpointTimerRef.current);
        checkpointTimerRef.current = null;
        const fn = pendingCheckpointFlushRef.current;
        pendingCheckpointFlushRef.current = null;
        fn();
      }
    }

    function onVisibilityChange() {
      if (document.visibilityState === "hidden") {
        flushPendingResumeOnHide();
      } else if (document.visibilityState === "visible") {
        refreshLocalMeta();
        flushNow();
      }
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", flushPendingResumeOnHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", flushPendingResumeOnHide);
    };
  }, [flushNow, ownerId, refreshLocalMeta]);

  const adoptRemoteCheckpoint = useCallback(
    async (remoteCheckpoint) => {
      if (!ownerId || !remoteCheckpoint) return;
      if (checkpointTimerRef.current) {
        clearTimeout(checkpointTimerRef.current);
        checkpointTimerRef.current = null;
      }
      pendingCheckpointFlushRef.current = null;
      const stampedAt = Math.max(
        remoteCheckpoint.updatedAt || 0,
        Date.now(),
      );
      localCheckpointRef.current = remoteCheckpoint;
      setLastLocalCheckpointAt(ownerId, stampedAt);
      setLastLocalAt(stampedAt);
      setLocalCheckpoint(remoteCheckpoint);
      await saveLocalCheckpoint(ownerId, remoteCheckpoint);
    },
    [ownerId],
  );

  const recordDeviceUiState = useCallback(
    (patch) => {
      if (!ownerId) return;
      pendingDevicePatchRef.current = {
        ...pendingDevicePatchRef.current,
        ...patch,
      };
      if (deviceUiTimerRef.current) {
        clearTimeout(deviceUiTimerRef.current);
      }
      deviceUiTimerRef.current = setTimeout(async () => {
        const mergedPatch = pendingDevicePatchRef.current;
        pendingDevicePatchRef.current = {};
        await saveDeviceResumeState(ownerId, mergedPatch);
      }, 350);
    },
    [ownerId],
  );

  const handleResolveConflict = useCallback(
    async (choice) => {
      if (!activeConflict || !ownerId) return;
      setResolvingConflict(true);
      try {
        const res = await resolveSyncConflict({
          convex,
          ownerId,
          conflict: activeConflict,
          choice,
        });
        setActiveConflict(null);
        await refreshLocalMeta();
        await flushNow();
        await onConflictResolved?.({ conflict: activeConflict, choice, result: res });
        onToast?.({
          title: "Conflict resolved",
          description:
            choice === "keep-local"
              ? "Kept this device's edits and synced to Convex."
              : choice === "use-cloud"
                ? "Loaded the cloud version."
                : "Preserved both versions as separate copies.",
        });
      } finally {
        setResolvingConflict(false);
      }
    },
    [activeConflict, convex, flushNow, onConflictResolved, onToast, ownerId, refreshLocalMeta],
  );

  const logAction = useCallback(
    async (kind, label, detail = "") => {
      if (!ownerId) return;
      await appendActionHistory(ownerId, { kind, label, detail });
      await refreshLocalMeta();
    },
    [ownerId, refreshLocalMeta],
  );

  // Choose the fresher checkpoint between cloud and local device cache
  const effectiveCheckpoint = (() => {
    if (!cloudCheckpoint) return localCheckpoint;
    if (!localCheckpoint) return cloudCheckpoint;
    return cloudCheckpoint.updatedAt >= (localCheckpoint.updatedAt || 0)
      ? cloudCheckpoint
      : localCheckpoint;
  })();

  const checkpointReady =
    !isOnline || !isAuthenticated || cloudCheckpoint !== undefined;

  const hasNewerRemoteCheckpoint =
    Boolean(cloudCheckpoint) &&
    Boolean(cloudCheckpoint.deviceId) &&
    cloudCheckpoint.deviceId !== getDeviceId() &&
    (cloudCheckpoint.updatedAt || 0) > lastLocalAt;

  return {
    isOnline,
    syncStatus,
    setSyncStatus,
    pendingCount,
    activeConflict,
    resolvingConflict,
    resolveConflict: handleResolveConflict,
    actionHistory,
    checkpoint: effectiveCheckpoint,
    checkpointReady,
    cloudCheckpoint,
    hasNewerRemoteCheckpoint,
    deviceState,
    saveCheckpoint,
    adoptRemoteCheckpoint,
    recordDeviceUiState,
    flushNow,
    refreshLocalMeta,
    logAction,
  };
}
