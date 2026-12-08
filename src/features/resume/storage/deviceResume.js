import {
  getLocalResumeValue,
  setLocalResumeValue,
} from "../../../shared/storage/indexedDb";
import { getDeviceId } from "../../../shared/sync/syncQueue";

function deviceKey(ownerId) {
  return `device:${ownerId}`;
}

function checkpointKey(ownerId) {
  return `checkpoint:${ownerId}`;
}

export async function loadDeviceResumeState(ownerId) {
  if (!ownerId) return null;
  return getLocalResumeValue(deviceKey(ownerId));
}

export async function saveDeviceResumeState(ownerId, patch) {
  if (!ownerId) return null;
  const current = (await loadDeviceResumeState(ownerId)) || {};
  const next = {
    ...current,
    ...patch,
    deviceId: getDeviceId(),
    viewportWidth:
      typeof window !== "undefined" ? window.innerWidth : current.viewportWidth,
    updatedAt: Date.now(),
  };
  return setLocalResumeValue(deviceKey(ownerId), next);
}

export async function loadLocalCheckpoint(ownerId) {
  if (!ownerId) return null;
  return getLocalResumeValue(checkpointKey(ownerId));
}

export async function saveLocalCheckpoint(ownerId, checkpoint) {
  if (!ownerId) return null;
  return setLocalResumeValue(checkpointKey(ownerId), {
    ...checkpoint,
    updatedAt: checkpoint.updatedAt || Date.now(),
  });
}

/**
 * Restore focus after rendering:
 * - On the same device with matching viewport, restore text caret/selection.
 * - On a different device (or screen width), scroll to the active section/question anchor and focus it.
 */
export function restoreViewportAndFocus({
  checkpoint,
  deviceState,
}) {
  if (typeof window === "undefined") return;
  const currentDeviceId = getDeviceId();
  const isSameDevice =
    Boolean(deviceState?.deviceId) &&
    deviceState.deviceId === currentDeviceId &&
    (!checkpoint?.deviceId || checkpoint.deviceId === currentDeviceId);

  const similarScreen =
    !deviceState?.viewportWidth ||
    Math.abs(window.innerWidth - deviceState.viewportWidth) < 160;

  const attemptRestore = (allowRetry) => {
    const questionId = checkpoint?.activeQuestionId || checkpoint?.selectedFieldId;
    const sectionId = checkpoint?.currentSectionId;
    const fieldKey =
      checkpoint?.activeFieldKey ||
      (isSameDevice ? deviceState?.textSelection?.fieldKey : null);
    const sel = deviceState?.textSelection;

    let inputEl = null;
    if (fieldKey) {
      inputEl = document.querySelector(`[data-field-key="${fieldKey}"]`);
    }
    if (!inputEl && questionId) {
      inputEl = document.querySelector(
        `[data-question-id="${questionId}"] input:not([type="checkbox"]):not([type="radio"]):not([type="file"]), [data-question-id="${questionId}"] textarea, [data-question-id="${questionId}"] select`,
      );
    }

    if (inputEl || questionId || sectionId) {
      const target =
        inputEl ||
        (questionId &&
          document.querySelector(`[data-question-id="${questionId}"]`)) ||
        (sectionId &&
          document.querySelector(`[data-section-id="${sectionId}"]`));
      if (target && typeof target.scrollIntoView === "function") {
        const rect = target.getBoundingClientRect();
        const comfortablyVisible =
          rect.top >= window.innerHeight * 0.14 &&
          rect.bottom <= window.innerHeight * 0.86;
        if (!comfortablyVisible) {
          target.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      } else if (allowRetry) {
        setTimeout(() => attemptRestore(false), 140);
        return;
      }
    }

    if (inputEl && typeof inputEl.focus === "function") {
      try {
        inputEl.focus({ preventScroll: true });
        if (
          isSameDevice &&
          sel &&
          typeof sel.start === "number" &&
          typeof inputEl.setSelectionRange === "function"
        ) {
          const len = (inputEl.value || "").length;
          inputEl.setSelectionRange(
            Math.min(sel.start, len),
            Math.min(sel.end ?? sel.start, len),
          );
        } else if (
          typeof inputEl.setSelectionRange === "function" &&
          typeof inputEl.value === "string"
        ) {
          const len = inputEl.value.length;
          inputEl.setSelectionRange(len, len);
        }
      } catch {
        // Non-text inputs ignore selection range
      }
    } else if (allowRetry && (fieldKey || questionId || sectionId)) {
      setTimeout(() => attemptRestore(false), 140);
    }
  };

  window.requestAnimationFrame(() => attemptRestore(true));
}

