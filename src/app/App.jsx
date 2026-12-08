import { UserButton, useUser } from "@clerk/react";
import { useCallback, useEffect, useRef, useState } from "react";
import AuthGate from "../features/auth/components/AuthGate";
import { useFormEditor } from "../features/forms/hooks/useFormEditor";
import { useFormsList } from "../features/forms/hooks/useFormsList";
import { formatTimestamp } from "../features/forms/model/formSchema";
import DashboardPage from "../features/forms/pages/DashboardPage";
import FormEditorPage from "../features/forms/pages/FormEditorPage";
import { useFormResponses } from "../features/responses/hooks/useFormResponses";
import { useRespondentFlow } from "../features/responses/hooks/useRespondentFlow";
import PublicFormPage from "../features/responses/pages/PublicFormPage";
import RespondPage from "../features/responses/pages/RespondPage";
import ResponsesPage from "../features/responses/pages/ResponsesPage";
import { useFormPresence } from "../features/resume/hooks/useFormPresence";
import { useResumeSync } from "../features/resume/hooks/useResumeSync";
import { restoreViewportAndFocus } from "../features/resume/storage/deviceResume";
import FormSettingsPage from "../features/settings/pages/FormSettingsPage";
import {
  getDeviceId,
  isLocalOnlyId,
  resolveCloudId,
} from "../shared/sync/syncQueue";
import Badge from "../shared/ui/Badge";
import Button from "../shared/ui/Button";
import ConfirmDialog from "../shared/ui/ConfirmDialog";
import ConflictDialog from "../shared/ui/ConflictDialog";
import {
  IconCheck,
  IconClose,
  IconCloud,
  IconHistory,
  IconMenu,
  IconOffline,
  IconPlus,
  IconRefresh,
} from "../shared/ui/Icons";
import ToastStack from "../shared/ui/Toast";
import { buildPublicShareUrl, buildRouteHash, parseRoute } from "./routes";

function SyncStatusBadge({ syncStatus, isOnline, pendingCount }) {
  if (!isOnline || syncStatus === "offline") {
    return (
      <Badge tone="warn">
        <IconOffline /> Offline{pendingCount > 0 ? ` · ${pendingCount} queued` : ""}
      </Badge>
    );
  }
  if (syncStatus === "conflict") {
    return <Badge tone="danger">Conflict</Badge>;
  }
  if (syncStatus === "saving-local") {
    return <Badge tone="info">Saving on this device…</Badge>;
  }
  if (syncStatus === "saved-local") {
    return (
      <Badge tone="info">
        Saved on this device{pendingCount > 0 ? ` (${pendingCount} queued)` : ""}
      </Badge>
    );
  }
  if (syncStatus === "syncing") {
    return <Badge tone="accent">Syncing…</Badge>;
  }
  if (syncStatus === "error") {
    return (
      <Badge tone="danger">
        Sync retry pending{pendingCount > 0 ? ` (${pendingCount})` : ""}
      </Badge>
    );
  }
  return (
    <Badge tone="success">
      <IconCheck /> Synced
    </Badge>
  );
}

function WorkspaceShell() {
  const { user } = useUser();
  const ownerId = user?.id || null;

  const [routeState, setRouteState] = useState(() => parseRoute());
  const [toasts, setToasts] = useState([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [pendingDeleteForm, setPendingDeleteForm] = useState(null);
  const [deletingForm, setDeletingForm] = useState(false);

  const initialAutoRestoredRef = useRef(false);
  const lastFollowedRemoteAtRef = useRef(0);
  const restoredViewportForKeyRef = useRef(null);
  const lastRemoteAnchorRef = useRef("");
  const creatingFormRef = useRef(false);
  const reloadFnsRef = useRef({});
  const saveCheckpointRef = useRef(null);

  const pushToast = useCallback((toast) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, ...toast }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const navigate = useCallback((formId, mode = "edit", options = {}) => {
    const resolvedFormId = formId ? resolveCloudId(formId) : null;
    const nextHash = buildRouteHash(mode, resolvedFormId || formId);
    const currentParsed = parseRoute(window.location.hash);
    const isModeChange = currentParsed.mode !== mode;
    
    if (window.location.hash !== nextHash) {
      if (options.recordCheckpoint === false) {
        window.history.replaceState(null, "", nextHash);
      } else {
        window.location.hash = nextHash;
      }
    }
    const parsed = parseRoute(nextHash);
    setRouteState(parsed);

    if (options.recordCheckpoint !== false) {
      const targetId = resolvedFormId || formId || undefined;
      saveCheckpointRef.current?.({
        route: parsed.route,
        mode: parsed.mode,
        activeFormId:
          targetId && !isLocalOnlyId(targetId) ? targetId : undefined,
        activeLocalFormId: targetId,
        // Reset position fields when switching modes to prevent cross-mode scroll interference
        ...(isModeChange ? {
          currentSectionId: undefined,
          currentSectionIndex: undefined,
          activeQuestionId: undefined,
          activeFieldKey: undefined,
          selectedFieldId: undefined,
        } : {}),
      });
    }
  }, []);

  // Re-route automatically if an offline-created local-form-* receives its Convex _id
  const handleEntitySynced = useCallback(
    ({ entityType, oldLocalId, record, merged, mergedFields }) => {
      if (merged) {
        pushToast({
          title: "Merged non-overlapping edits",
          description: `Kept changes in ${mergedFields?.length || 1} field(s) alongside updates from another device.`,
        });
        if (entityType === "response") {
          reloadFnsRef.current.reloadDraft?.(true);
        } else if (entityType === "form") {
          reloadFnsRef.current.reloadForm?.(true);
        }
      }
      if (entityType === "form_deleted") {
        reloadFnsRef.current.refreshForms?.();
        return;
      }
      if (entityType !== "form" || !record?._id) return;
      if (oldLocalId !== record._id) {
        reloadFnsRef.current.refreshForms?.();
      }
      const curr = parseRoute(window.location.hash);
      if (curr.formId === oldLocalId) {
        const nextHash = buildRouteHash(curr.mode, record._id);
        window.history.replaceState(null, "", nextHash);
        const nextParsed = parseRoute(nextHash);
        setRouteState(nextParsed);
        saveCheckpointRef.current?.({
          route: nextParsed.route,
          mode: nextParsed.mode,
          activeFormId: record._id,
          activeLocalFormId: record._id,
        });
      }
    },
    [pushToast],
  );

  const handleConflictResolved = useCallback(async () => {
    await Promise.all([
      reloadFnsRef.current.refreshForms?.(),
      reloadFnsRef.current.reloadForm?.(true),
      reloadFnsRef.current.reloadDraft?.(true),
      reloadFnsRef.current.refreshResponses?.(),
    ]);
  }, []);

  const {
    isOnline,
    syncStatus,
    setSyncStatus,
    pendingCount,
    activeConflict,
    resolvingConflict,
    resolveConflict,
    actionHistory,
    checkpoint,
    checkpointReady,
    cloudCheckpoint,
    hasNewerRemoteCheckpoint,
    deviceState,
    saveCheckpoint,
    adoptRemoteCheckpoint,
    recordDeviceUiState,
    flushNow,
  } = useResumeSync({
    ownerId,
    onToast: pushToast,
    onEntitySynced: handleEntitySynced,
    onConflictResolved: handleConflictResolved,
  });

  useEffect(() => {
    saveCheckpointRef.current = saveCheckpoint;
  }, [saveCheckpoint]);

  const {
    forms,
    submissionCounts,
    loading: formsLoading,
    refreshForms,
    createNewForm,
    deleteForm,
  } = useFormsList({
    ownerId,
    onFlush: flushNow,
    onStatusChange: setSyncStatus,
  });

  const {
    form: activeForm,
    loading: formLoading,
    updateForm,
    undoForm,
    redoForm,
    canUndo,
    canRedo,
    reloadForm,
  } = useFormEditor({
    ownerId,
    formIdParam: routeState.formId,
    onFlush: flushNow,
    onStatusChange: setSyncStatus,
    onCheckpointSave: saveCheckpoint,
  });

  const {
    draft: activeDraft,
    loading: draftLoading,
    updateDraft,
    submitNow,
    startFreshResponse,
    reloadDraft,
  } = useRespondentFlow({
    ownerId,
    form: activeForm,
    isPreview: routeState.mode === "preview",
    onFlush: flushNow,
    onStatusChange: setSyncStatus,
    onCheckpointSave: saveCheckpoint,
  });

  const {
    responses: formResponses,
    loading: responsesLoading,
    refreshResponses,
  } = useFormResponses({
    ownerId,
    form: activeForm,
  });

  const isViewingForm = Boolean(
    routeState.formId && routeState.mode !== "dashboard",
  );
  const { deviceCount, otherDevices } = useFormPresence({
    ownerId,
    formId: activeForm?._id || routeState.formId,
    mode: routeState.mode,
    enabled: isViewingForm,
  });

  useEffect(() => {
    reloadFnsRef.current = {
      refreshForms,
      reloadForm,
      reloadDraft,
      refreshResponses,
    };
  }, [refreshForms, reloadForm, reloadDraft, refreshResponses]);

  useEffect(() => {
    if (!mobileNavOpen && !historyOpen) return;
    function onKeyDown(e) {
      if (e.key === "Escape") {
        setMobileNavOpen(false);
        setHistoryOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [historyOpen, mobileNavOpen]);

  // Refresh local caches only on offline->online transition or deleted/migrated entities
  // (Convex useQuery subscriptions already update forms, responses, and drafts live)
  const wasOfflineRef = useRef(!isOnline);
  useEffect(() => {
    if (wasOfflineRef.current && isOnline && syncStatus === "synced") {
      wasOfflineRef.current = false;
      refreshForms();
      reloadForm();
      reloadDraft();
      refreshResponses();
    } else if (!isOnline) {
      wasOfflineRef.current = true;
    }
  }, [isOnline, syncStatus, refreshForms, reloadForm, reloadDraft, refreshResponses]);

  // Listen to browser hashchange (back/forward navigation)
  useEffect(() => {
    function onHashChange() {
      const parsed = parseRoute(window.location.hash);
      setRouteState(parsed);
      if (initialAutoRestoredRef.current) {
        const targetId = parsed.formId ? resolveCloudId(parsed.formId) : undefined;
        saveCheckpointRef.current?.({
          route: parsed.route,
          mode: parsed.mode,
          activeFormId:
            targetId && !isLocalOnlyId(targetId) ? targetId : undefined,
          activeLocalFormId: targetId,
        });
      }
    }
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  // Auto-reconstruct working state on open or refresh when a newer cross-device checkpoint exists
  useEffect(() => {
    if (initialAutoRestoredRef.current) return;
    if (!checkpointReady) return;

    const rawHash = window.location.hash;
    const isLandingRoot = !rawHash || rawHash === "#" || rawHash === "#/";
    const candidate = hasNewerRemoteCheckpoint ? cloudCheckpoint : checkpoint;
    const targetId =
      candidate?.activeFormId || candidate?.activeLocalFormId;

    const targetReachable =
      !targetId || !hasNewerRemoteCheckpoint || !isLocalOnlyId(targetId);

    const shouldRestore =
      targetReachable &&
      ((isLandingRoot &&
        Boolean(candidate?.mode) &&
        candidate.mode !== "dashboard" &&
        Boolean(targetId)) ||
        (hasNewerRemoteCheckpoint &&
          Boolean(candidate?.route) &&
          candidate.route !== routeState.route));

    initialAutoRestoredRef.current = true;
    if (hasNewerRemoteCheckpoint && cloudCheckpoint?.updatedAt) {
      lastFollowedRemoteAtRef.current = cloudCheckpoint.updatedAt;
      adoptRemoteCheckpoint(cloudCheckpoint);
    }

    if (shouldRestore) {
      const timer = setTimeout(() => {
        navigate(
          targetId ? resolveCloudId(targetId) : null,
          candidate.mode || "dashboard",
          { recordCheckpoint: false },
        );
        pushToast({
          title: hasNewerRemoteCheckpoint
            ? "State reconstructed from other device"
            : "Session restored",
          description: `Resumed in ${candidate.mode} mode.`,
        });
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [
    adoptRemoteCheckpoint,
    checkpoint,
    checkpointReady,
    cloudCheckpoint,
    hasNewerRemoteCheckpoint,
    navigate,
    pushToast,
    routeState.route,
  ]);

  // Automatically follow another device live whenever a newer remote checkpoint arrives
  useEffect(() => {
    if (!initialAutoRestoredRef.current || !checkpointReady) return;
    if (!hasNewerRemoteCheckpoint || !cloudCheckpoint?.route) return;

    const remoteAt = cloudCheckpoint.updatedAt || 0;
    if (remoteAt <= lastFollowedRemoteAtRef.current) return;

    const targetId =
      cloudCheckpoint.activeFormId || cloudCheckpoint.activeLocalFormId;
    if (targetId && isLocalOnlyId(targetId)) return;
    if (syncStatus === "conflict" || syncStatus === "saving-local") return;

    lastFollowedRemoteAtRef.current = remoteAt;
    adoptRemoteCheckpoint(cloudCheckpoint);

    if (cloudCheckpoint.route !== routeState.route) {
      const timer = setTimeout(() => {
        restoredViewportForKeyRef.current = null;
        navigate(
          targetId ? resolveCloudId(targetId) : null,
          cloudCheckpoint.mode || "dashboard",
          { recordCheckpoint: false },
        );
        pushToast({
          title: "Followed active device",
          description: `Switched to ${cloudCheckpoint.mode || "workspace"} mode.`,
        });
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [
    adoptRemoteCheckpoint,
    checkpointReady,
    cloudCheckpoint,
    hasNewerRemoteCheckpoint,
    navigate,
    pushToast,
    routeState.route,
    syncStatus,
  ]);


  // Restore viewport section/field anchor on route/form load
  // Only for remote checkpoints (from other devices), not for local tab switches
  useEffect(() => {
    if (!activeForm || formLoading || !checkpointReady) return;
    const isRemoteCheckpoint =
      Boolean(checkpoint?.deviceId) && checkpoint.deviceId !== getDeviceId();
    
    // Skip restoration for local checkpoints to prevent unwanted scrolling on tab switches
    if (!isRemoteCheckpoint) return;

    const remoteAnchor = [
      checkpoint?.currentSectionId || "",
      checkpoint?.selectedFieldId || "",
      checkpoint?.activeQuestionId || "",
      checkpoint?.activeFieldKey || "",
    ].join("|");
    const key = [
      routeState.route,
      activeForm.localId,
      activeDraft?.currentSectionIndex ?? "",
      `remote:${remoteAnchor}:${checkpoint?.updatedAt || ""}`,
    ].join(":");
    if (restoredViewportForKeyRef.current === key) return;
    restoredViewportForKeyRef.current = key;
    if (
      typeof document !== "undefined" &&
      document.activeElement?.matches?.("input, textarea, select")
    ) {
      return;
    }

    const anchorChanged = lastRemoteAnchorRef.current !== remoteAnchor;
    lastRemoteAnchorRef.current = remoteAnchor;

    restoreViewportAndFocus({
      checkpoint,
      deviceState,
    });
  }, [
    activeDraft?.currentSectionIndex,
    activeForm,
    checkpoint,
    checkpointReady,
    deviceState,
    formLoading,
    routeState.route,
  ]);

  async function handleCreateForm() {
    if (creatingFormRef.current) return;
    creatingFormRef.current = true;
    try {
      const created = await createNewForm();
      if (created) {
        navigate(resolveCloudId(created.localId), "edit");
      }
    } finally {
      creatingFormRef.current = false;
    }
  }

  function handleResumeFromBanner() {
    if (!checkpoint) return;
    const targetId = checkpoint.activeFormId || checkpoint.activeLocalFormId;
    if (targetId) {
      navigate(resolveCloudId(targetId), checkpoint.mode || "edit");
    }
  }

  const handleCopyShareLink = useCallback(
    async (targetForm) => {
      const fid = resolveCloudId(targetForm?._id || targetForm?.localId);
      if (!fid || isLocalOnlyId(fid)) {
        pushToast({
          title: "Form is still syncing",
          description: "Wait a moment for Convex sync before sharing the link.",
        });
        return;
      }
      const url = buildPublicShareUrl(fid);
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(url);
        }
        pushToast({
          title: "Share link copied",
          description: "Anyone with this link can fill and submit this form.",
        });
      } catch {
        pushToast({
          title: "Share link ready",
          description: url,
        });
      }
    },
    [pushToast],
  );

  async function handleConfirmDeleteForm() {
    if (!pendingDeleteForm) return;
    const target = pendingDeleteForm;
    const targetIds = new Set(
      [target._id, target.localId, resolveCloudId(target.localId)].filter(Boolean),
    );
    setDeletingForm(true);
    try {
      await deleteForm(target);
      if (targetIds.has(routeState.formId) || targetIds.has(checkpoint?.activeFormId) || targetIds.has(checkpoint?.activeLocalFormId)) {
        await saveCheckpoint({
          route: "/dashboard",
          mode: "dashboard",
          activeFormId: undefined,
          activeLocalFormId: undefined,
          activeResponseId: undefined,
          currentSectionId: undefined,
          currentSectionIndex: undefined,
          activeQuestionId: undefined,
          selectedFieldId: undefined,
        });
      }
      if (targetIds.has(routeState.formId)) {
        navigate(null, "dashboard");
      }
      setPendingDeleteForm(null);
      pushToast({
        title: "Form deleted",
        description: `"${target.title || "Untitled Form"}" was removed.`,
      });
    } finally {
      setDeletingForm(false);
    }
  }

  const currentFormId = activeForm?._id || activeForm?.localId || routeState.formId;
  const formNavModes = [
    { id: "edit", label: "Editor" },
    { id: "preview", label: "Preview" },
    { id: "respond", label: "Respondent" },
    { id: "settings", label: "Settings" },
    { id: "responses", label: "Responses" },
  ];

  function handleNavSelect(formId, mode) {
    setMobileNavOpen(false);
    navigate(formId, mode);
  }

  function renderSidebarSections() {
    return (
      <>
        <div>
          <div className="ff-sidebar-section-label">Workspace</div>
          <div className="ff-nav-list">
            <button
              type="button"
              className={`ff-nav-item ${routeState.mode === "dashboard" ? "active" : ""}`}
              onClick={() => handleNavSelect(null, "dashboard")}
            >
              <span className="ff-nav-item-label">
                <IconCloud /> Forms dashboard
              </span>
            </button>
            <button
              type="button"
              className="ff-nav-item"
              onClick={() => {
                setMobileNavOpen(false);
                handleCreateForm();
              }}
            >
              <span className="ff-nav-item-label">
                <IconPlus /> New blank form
              </span>
            </button>
          </div>
        </div>

        {currentFormId && (
          <div>
            <div className="ff-sidebar-section-label">Active form</div>
            <div className="ff-nav-list">
              {formNavModes.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`ff-nav-item ${routeState.mode === item.id ? "active" : ""}`}
                  onClick={() => handleNavSelect(currentFormId, item.id)}
                >
                  <span className="ff-nav-item-label">{item.label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {forms.length > 0 && (
          <div>
            <div className="ff-sidebar-section-label">Recent forms</div>
            <div className="ff-nav-list">
              {forms.slice(0, 6).map((f) => {
                const fid = f._id || f.localId;
                return (
                  <button
                    key={f.localId}
                    type="button"
                    className={`ff-nav-item ${currentFormId === fid ? "active" : ""}`}
                    onClick={() => handleNavSelect(fid, "edit")}
                  >
                    <span className="ff-nav-item-label">
                      {f.title || "Untitled Form"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </>
    );
  }

  const activeAccent =
    routeState.mode !== "dashboard" && activeForm?.settings?.themeColor
      ? activeForm.settings.themeColor
      : null;

  const shellThemeStyle = activeAccent
    ? {
        "--accent": activeAccent,
        "--accent-hover": `color-mix(in srgb, ${activeAccent} 86%, #000)`,
        "--accent-soft": `color-mix(in srgb, ${activeAccent} 12%, transparent)`,
        "--accent-border": `color-mix(in srgb, ${activeAccent} 36%, transparent)`,
      }
    : undefined;

  return (
    <div className="ff-shell" style={shellThemeStyle}>
      <header className="ff-topbar">
        <div className="ff-topbar-left">
          <Button
            variant="ghost"
            className="ff-hamburger"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={mobileNavOpen}
          >
            <IconMenu />
          </Button>

          <button
            type="button"
            className="ff-brand"
            onClick={() => handleNavSelect(null, "dashboard")}
          >
            <span className="ff-brand-mark" aria-hidden="true">
              F
            </span>
            <span>FormFlow</span>
          </button>

          {routeState.formId && (
            <span className="ff-topbar-crumb">
              / {activeForm?.title || "Form"}
            </span>
          )}
        </div>

        <div className="ff-topbar-right">
          {isViewingForm && deviceCount >= 2 && (
            <Badge
              tone="info"
              className="ff-presence-badge"
              title={`Active sessions: ${otherDevices
                .map((d) => `${d.deviceLabel || "Device"} (${d.mode})`)
                .join(", ")}`}
            >
              <span className="ff-presence-dot" aria-hidden="true" />
              Open on {deviceCount} devices
            </Badge>
          )}
          <SyncStatusBadge
            syncStatus={syncStatus}
            isOnline={isOnline}
            pendingCount={pendingCount}
          />
          {pendingCount > 0 && isOnline && (
            <Button size="sm" onClick={flushNow} title="Sync queued changes" aria-label="Sync queued changes">
              <IconRefresh />
              <span className="ff-hide-mobile">Sync now</span>
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setHistoryOpen(true)}
            aria-label="Open sync and action history"
            title="Sync history"
          >
            <IconHistory />
            <span className="ff-hide-mobile">History</span>
          </Button>
          <UserButton />
        </div>
      </header>

      <div className="ff-body">
        <aside className="ff-sidebar" aria-label="Workspace navigation">
          {renderSidebarSections()}
        </aside>

        <main className="ff-main">
          {currentFormId && routeState.mode !== "dashboard" && (
            <div className="ff-mode-bar" role="navigation" aria-label="Form sections">
              {formNavModes.map((item) => (
                <Button
                  key={item.id}
                  size="sm"
                  variant={routeState.mode === item.id ? "primary" : "default"}
                  onClick={() => navigate(currentFormId, item.id)}
                >
                  {item.label}
                </Button>
              ))}
            </div>
          )}

          {routeState.mode === "dashboard" && (
            <DashboardPage
              forms={forms}
              submissionCounts={submissionCounts}
              loading={formsLoading}
              checkpoint={checkpoint}
              initialSearch={checkpoint?.searchQuery || ""}
              initialFilter={checkpoint?.statusFilter || "all"}
              onCreateForm={handleCreateForm}
              onOpenForm={(id) => navigate(id, "edit")}
              onNavigateMode={navigate}
              onCopyShareLink={handleCopyShareLink}
              onDeleteForm={(f) => setPendingDeleteForm(f)}
              onResumeCheckpoint={handleResumeFromBanner}
              onFilterStateChange={(patch) => saveCheckpoint(patch)}
            />
          )}

          {routeState.mode === "edit" && (
            <FormEditorPage
              key={activeForm?.localId || routeState.formId}
              form={activeForm}
              loading={formLoading}
              checkpoint={checkpoint}
              canUndo={canUndo}
              canRedo={canRedo}
              onUndo={undoForm}
              onRedo={redoForm}
              onCopyShareLink={handleCopyShareLink}
              onUpdateForm={updateForm}
              onNavigateMode={navigate}
              onCheckpointSave={saveCheckpoint}
              onDeviceUiSave={recordDeviceUiState}
            />
          )}

          {(routeState.mode === "respond" || routeState.mode === "preview") && (
            <RespondPage
              key={`${activeForm?.localId || routeState.formId}:${routeState.mode}`}
              form={activeForm}
              draft={activeDraft}
              activeFieldKey={checkpoint?.activeFieldKey || null}
              loading={formLoading || draftLoading}
              isPreview={routeState.mode === "preview"}
              onUpdateDraft={updateDraft}
              onSubmitDraft={submitNow}
              onStartNew={startFreshResponse}
              onNavigateMode={navigate}
              onCheckpointSave={saveCheckpoint}
              onDeviceUiSave={recordDeviceUiState}
            />
          )}

          {routeState.mode === "settings" && (
            <FormSettingsPage
              form={activeForm}
              loading={formLoading}
              onUpdateForm={updateForm}
              onCopyShareLink={handleCopyShareLink}
              onDeleteForm={(f) => setPendingDeleteForm(f)}
              onNavigateMode={navigate}
            />
          )}

          {routeState.mode === "responses" && (
            <ResponsesPage
              form={activeForm}
              responses={formResponses}
              loading={formLoading || responsesLoading}
              onNavigateMode={navigate}
            />
          )}
        </main>
      </div>

      {mobileNavOpen && (
        <div
          className="ff-drawer-backdrop ff-drawer-backdrop-left"
          onClick={() => setMobileNavOpen(false)}
        >
          <nav
            className="ff-drawer ff-drawer-left"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile workspace navigation"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ff-row-between">
              <div className="ff-row" style={{ gap: 8 }}>
                <span className="ff-brand-mark" aria-hidden="true">
                  F
                </span>
                <strong style={{ fontSize: 15 }}>FormFlow</strong>
              </div>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
              >
                <IconClose />
              </Button>
            </div>

            {renderSidebarSections()}
          </nav>
        </div>
      )}

      {historyOpen && (
        <div
          className="ff-drawer-backdrop"
          onClick={() => setHistoryOpen(false)}
        >
          <div
            className="ff-drawer"
            role="dialog"
            aria-label="Sync and action history"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="ff-row-between">
              <strong style={{ fontSize: 16 }}>StateSync History</strong>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setHistoryOpen(false)}
              >
                Close
              </Button>
            </div>

            <div style={{ fontSize: 12.5, color: "var(--text-secondary)" }}>
              Queue: {pendingCount} pending · Status: {syncStatus}
            </div>

            {actionHistory.length === 0 ? (
              <p style={{ color: "var(--text-muted)", fontSize: 13 }}>
                No sync actions recorded on this device yet.
              </p>
            ) : (
              <div className="ff-stack" style={{ gap: 8 }}>
                {actionHistory.map((item) => (
                  <div
                    key={item.id}
                    style={{
                      padding: 10,
                      borderRadius: "var(--radius-sm)",
                      border: "1px solid var(--border-subtle)",
                      background: "var(--bg-canvas)",
                    }}
                  >
                    <div className="ff-row-between" style={{ marginBottom: 3 }}>
                      <strong style={{ fontSize: 13 }}>{item.label}</strong>
                      <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                        {formatTimestamp(item.timestamp)}
                      </span>
                    </div>
                    {item.detail && (
                      <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                        {item.detail}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <ConflictDialog
        conflict={activeConflict}
        resolving={resolvingConflict}
        onResolve={resolveConflict}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteForm)}
        title={`Delete "${pendingDeleteForm?.title || "Untitled Form"}"?`}
        description="This deletes the form and its saved responses from this device and Convex. This action cannot be undone."
        confirmLabel={deletingForm ? "Deleting…" : "Delete form"}
        danger
        busy={deletingForm}
        onConfirm={handleConfirmDeleteForm}
        onCancel={() => setPendingDeleteForm(null)}
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) =>
          setToasts((prev) => prev.filter((item) => item.id !== id))
        }
      />
    </div>
  );
}

export default function App() {
  const [routeState, setRouteState] = useState(() => parseRoute());

  useEffect(() => {
    const onHashChange = () => setRouteState(parseRoute());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  if (routeState.mode === "public" && routeState.formId) {
    return (
      <PublicFormPage
        key={routeState.formId}
        formId={routeState.formId}
      />
    );
  }

  return (
    <AuthGate>
      <WorkspaceShell />
    </AuthGate>
  );
}
