import { useEffect, useMemo, useState } from "react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { getDeviceId, isLocalOnlyId, resolveCloudId } from "../../../shared/sync/syncQueue";

const HEARTBEAT_INTERVAL_MS = 12_000;
const PRESENCE_STALE_MS = 35_000;

function detectDeviceLabel() {
  if (typeof navigator === "undefined") return "Browser";
  const ua = navigator.userAgent || "";
  if (/iPad|Tablet/i.test(ua)) return "Tablet";
  if (/Mobile|Android|iPhone|iPod/i.test(ua)) return "Mobile";
  if (/Mac/i.test(ua)) return "Mac";
  if (/Win/i.test(ua)) return "Windows";
  if (/Linux/i.test(ua)) return "Linux";
  return "Desktop";
}

/**
 * Tracks active devices viewing or editing a synced form.
 * Heartbeats run periodically and whenever the tab returns to foreground;
 * query filtering uses a client-side clock tick so Convex queries remain pure.
 */
export function useFormPresence({ ownerId, formId, mode, enabled = true }) {
  const { isAuthenticated } = useConvexAuth();
  const [nowMs, setNowMs] = useState(() => Date.now());
  const deviceId = useMemo(() => getDeviceId(), []);
  const deviceLabel = useMemo(() => detectDeviceLabel(), []);

  const resolvedFormId = formId ? resolveCloudId(formId) : null;
  const isActive =
    enabled &&
    Boolean(ownerId) &&
    isAuthenticated &&
    Boolean(resolvedFormId) &&
    !isLocalOnlyId(resolvedFormId);

  const sendHeartbeat = useMutation(api.presence.heartbeat);
  const sendLeave = useMutation(api.presence.leave);

  const rows = useQuery(
    api.presence.listActiveDevices,
    isActive ? { formId: resolvedFormId } : "skip",
  );

  // Periodic client clock tick so expired heartbeats drop off even without new writes
  useEffect(() => {
    if (!isActive) return;
    const tick = setInterval(() => {
      setNowMs(Date.now());
    }, 10_000);
    return () => clearInterval(tick);
  }, [isActive]);

  // Send heartbeats & leave signal
  useEffect(() => {
    if (!isActive || !resolvedFormId) return;
    let disposed = false;

    const pulse = () => {
      if (
        disposed ||
        (typeof navigator !== "undefined" && navigator.onLine === false)
      ) {
        return;
      }
      setNowMs(Date.now());
      sendHeartbeat({
        formId: resolvedFormId,
        deviceId,
        mode: mode || "edit",
        deviceLabel,
      }).catch(() => {});
    };

    pulse();
    const interval = setInterval(pulse, HEARTBEAT_INTERVAL_MS);

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        pulse();
      }
    };
    const onOnline = () => {
      pulse();
    };
    const onPageHide = () => {
      sendLeave({ formId: resolvedFormId, deviceId }).catch(() => {});
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    window.addEventListener("pagehide", onPageHide);

    return () => {
      disposed = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pagehide", onPageHide);
      sendLeave({ formId: resolvedFormId, deviceId }).catch(() => {});
    };
  }, [deviceId, deviceLabel, isActive, mode, resolvedFormId, sendHeartbeat, sendLeave]);

  const activeDevices = useMemo(() => {
    if (!isActive || !rows) return [];
    const cutoff = nowMs - PRESENCE_STALE_MS;
    const recent = rows.filter(
      (row) => row.deviceId === deviceId || row.lastSeenAt >= cutoff,
    );
    const hasSelf = recent.some((row) => row.deviceId === deviceId);
    if (!hasSelf) {
      return [
        {
          deviceId,
          deviceLabel,
          mode: mode || "edit",
          lastSeenAt: nowMs,
        },
        ...recent,
      ];
    }
    return recent;
  }, [deviceId, deviceLabel, isActive, mode, nowMs, rows]);

  const otherDevices = useMemo(
    () => activeDevices.filter((row) => row.deviceId !== deviceId),
    [activeDevices, deviceId],
  );

  return {
    deviceCount: isActive ? activeDevices.length : 0,
    activeDevices,
    otherDevices,
  };
}

