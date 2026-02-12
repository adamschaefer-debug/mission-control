const PRIORITIES = ["low", "medium", "high", "critical"];
const STATUSES = ["planned", "active", "blocked", "completed", "aborted"];

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function requestJson(fetchImpl, path, init) {
  const response = await fetchImpl(path, {
    headers: { "content-type": "application/json" },
    ...init,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error || `Request failed: ${response.status}`);
  }
  return payload;
}

function renderMissionList(items) {
  if (!items.length) {
    return `<li class="mission-card">No missions yet. Create one to get started.</li>`;
  }

  return items
    .map((mission) => {
      const description = mission.description ? `<p class="mission-card__description">${escapeHtml(mission.description)}</p>` : "";
      return `
<li class="mission-card" data-mission-id="${escapeHtml(mission.id)}">
  <div class="mission-card__row">
    <span class="mission-card__title">${escapeHtml(mission.title)}</span>
    <span class="mission-card__meta">
      <span class="badge">${escapeHtml(mission.priority)}</span>
      <span class="badge">${escapeHtml(mission.status)}</span>
    </span>
  </div>
  ${description}
  <div class="mission-card__actions">
    <button type="button" data-edit-id="${escapeHtml(mission.id)}">Edit</button>
  </div>
</li>`;
    })
    .join("\n");
}

function formatTimestamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Unknown timestamp";
  }
  return date.toLocaleString();
}

function renderCaptainLogList(logs) {
  if (!logs.length) {
    return `<li class="mission-card">No captain logs for this context yet.</li>`;
  }

  return logs
    .map((log) => {
      const scope = log.mission_id ? `Mission ${escapeHtml(log.mission_id)}` : "All Missions";
      return `
<li class="mission-card" data-log-id="${escapeHtml(log.id)}">
  <div class="mission-card__row">
    <strong>${escapeHtml(scope)}</strong>
    <span class="badge">${escapeHtml(formatTimestamp(log.created_at))}</span>
  </div>
  <p class="mission-card__description">${escapeHtml(log.entry)}</p>
</li>`;
    })
    .join("\n");
}

function isComplete(value) {
  return value === true || value === 1;
}

function renderChecklistItems(items) {
  if (!items.length) {
    return `<li class="mission-card">No checklist items yet for this mission.</li>`;
  }

  return items
    .map((item) => {
      const complete = isComplete(item.is_complete);
      return `
<li class="mission-card" data-checklist-id="${escapeHtml(item.id)}">
  <div class="mission-card__row">
    <span class="mission-card__title">${complete ? "✅" : "⬜"} ${escapeHtml(item.label)}</span>
    <span class="mission-card__meta">#${Number(item.sort_order ?? 0) + 1}</span>
  </div>
  <div class="mission-card__actions">
    <button
      type="button"
      data-toggle-id="${escapeHtml(item.id)}"
      data-is-complete="${complete ? "1" : "0"}"
    >
      ${complete ? "Mark Incomplete" : "Mark Complete"}
    </button>
  </div>
</li>`;
    })
    .join("\n");
}

function renderRunDetails(runResult) {
  if (!runResult) {
    return "No mission run executed yet.";
  }

  const fromStatus = runResult.run?.from_status ?? "unknown";
  const toStatus = runResult.run?.to_status ?? runResult.mission?.status ?? "unknown";
  const triggeredAt = formatTimestamp(runResult.run?.triggered_at ?? runResult.mission?.updated_at);

  return `Transition: ${fromStatus} → ${toStatus} at ${triggeredAt}`;
}

function readMissionForm(refs) {
  return {
    id: refs.missionId.value.trim() || null,
    title: refs.title.value.trim(),
    description: refs.description.value.trim() || null,
    priority: refs.priority.value,
    status: refs.statusField.value,
  };
}

function resetMissionForm(refs) {
  refs.heading.textContent = "Create Mission";
  refs.missionId.value = "";
  refs.title.value = "";
  refs.description.value = "";
  refs.priority.value = "medium";
  refs.statusField.value = "planned";
  refs.cancel.hidden = true;
}

function setBusy(refs, isBusy) {
  refs.save.disabled = isBusy;
  refs.cancel.disabled = isBusy;
}

function setMessage(el, text) {
  el.textContent = text || "";
  el.hidden = !text;
}

function syncMissionOptions(selectElement, missions, selectedMissionId, allLabel) {
  const options = [
    `<option value="">${allLabel}</option>`,
    ...missions.map((mission) => `<option value="${escapeHtml(mission.id)}">${escapeHtml(mission.title)}</option>`),
  ];
  selectElement.innerHTML = options.join("\n");
  selectElement.value = selectedMissionId || "";
}

export function createMissionBoardApp({ refs, fetchImpl = fetch }) {
  const state = { missions: [], logs: [], checklist: [], lastRunResult: null };

  async function refreshLogs() {
    refs.logLoading.hidden = false;
    setMessage(refs.logError, "");

    try {
      const missionId = refs.logMission.value.trim();
      const query = missionId ? `?missionId=${encodeURIComponent(missionId)}` : "";
      const payload = await requestJson(fetchImpl, `/api/logs${query}`);
      state.logs = payload.logs || [];
      refs.logList.innerHTML = renderCaptainLogList(state.logs);
      refs.status.textContent = `Loaded ${state.logs.length} captain log${state.logs.length === 1 ? "" : "s"}.`;
    } catch (error) {
      setMessage(refs.logError, error.message || "Failed to load captain logs.");
      refs.status.textContent = "Captain log uplink error.";
    } finally {
      refs.logLoading.hidden = true;
    }
  }

  async function refreshChecklist() {
    refs.checklistLoading.hidden = false;
    setMessage(refs.checklistError, "");

    try {
      const missionId = refs.checklistMission.value.trim();
      if (!missionId) {
        state.checklist = [];
        refs.checklistList.innerHTML = '<li class="mission-card">Select a mission to view its launch checklist.</li>';
        refs.status.textContent = "Select a mission to load checklist items.";
        return;
      }

      const payload = await requestJson(fetchImpl, `/api/checklist?missionId=${encodeURIComponent(missionId)}`);
      state.checklist = payload.checklist || [];
      refs.checklistList.innerHTML = renderChecklistItems(state.checklist);
      refs.status.textContent = `Loaded ${state.checklist.length} checklist item${state.checklist.length === 1 ? "" : "s"}.`;
    } catch (error) {
      setMessage(refs.checklistError, error.message || "Failed to load checklist.");
      refs.status.textContent = "Checklist uplink error.";
    } finally {
      refs.checklistLoading.hidden = true;
    }
  }

  async function refreshMissions() {
    refs.listLoading.hidden = false;
    setMessage(refs.listError, "");

    try {
      const selectedLogMissionId = refs.logMission.value.trim() || "";
      const selectedRunMissionId = refs.runMission.value.trim() || "";
      const selectedChecklistMissionId = refs.checklistMission.value.trim() || "";
      const payload = await requestJson(fetchImpl, "/api/missions");
      state.missions = payload.missions || [];
      refs.list.innerHTML = renderMissionList(state.missions);
      syncMissionOptions(refs.logMission, state.missions, selectedLogMissionId, "All missions");
      syncMissionOptions(refs.runMission, state.missions, selectedRunMissionId, "Select mission");
      syncMissionOptions(refs.checklistMission, state.missions, selectedChecklistMissionId, "Select mission");
      refs.status.textContent = `Loaded ${state.missions.length} mission${state.missions.length === 1 ? "" : "s"}.`;
    } catch (error) {
      setMessage(refs.listError, error.message || "Failed to load missions");
      refs.status.textContent = "Mission uplink error.";
    } finally {
      refs.listLoading.hidden = true;
    }
  }

  function editMission(id) {
    const mission = state.missions.find((item) => item.id === id);
    if (!mission) {
      setMessage(refs.formError, "Mission not found. Refresh and try again.");
      return;
    }

    refs.heading.textContent = `Edit Mission: ${mission.title}`;
    refs.missionId.value = mission.id;
    refs.title.value = mission.title;
    refs.description.value = mission.description || "";
    refs.priority.value = PRIORITIES.includes(mission.priority) ? mission.priority : "medium";
    refs.statusField.value = STATUSES.includes(mission.status) ? mission.status : "planned";
    refs.cancel.hidden = false;
    refs.status.textContent = `Editing mission ${mission.title}.`;
    refs.title.focus();
  }

  async function saveMission() {
    const form = readMissionForm(refs);
    setMessage(refs.formError, "");

    if (!form.title) {
      setMessage(refs.formError, "Title is required.");
      return;
    }
    if (!PRIORITIES.includes(form.priority)) {
      setMessage(refs.formError, "Priority selection is invalid.");
      return;
    }
    if (!STATUSES.includes(form.status)) {
      setMessage(refs.formError, "Status selection is invalid.");
      return;
    }

    setBusy(refs, true);

    try {
      if (form.id) {
        await requestJson(fetchImpl, `/api/missions/${encodeURIComponent(form.id)}`, {
          method: "PATCH",
          body: JSON.stringify({
            title: form.title,
            description: form.description,
            priority: form.priority,
            status: form.status,
          }),
        });
        refs.status.textContent = "Mission updated.";
      } else {
        await requestJson(fetchImpl, "/api/missions", {
          method: "POST",
          body: JSON.stringify({
            title: form.title,
            description: form.description,
            priority: form.priority,
            status: form.status,
          }),
        });
        refs.status.textContent = "Mission created.";
      }

      resetMissionForm(refs);
      await refreshMissions();
      await refreshLogs();
      await refreshChecklist();
    } catch (error) {
      setMessage(refs.formError, error.message || "Failed to save mission.");
      refs.status.textContent = "Mission save failed.";
    } finally {
      setBusy(refs, false);
    }
  }

  async function saveCaptainLog() {
    const entry = refs.logEntry.value.trim();
    const missionId = refs.logMission.value.trim() || null;
    setMessage(refs.logError, "");

    if (!entry) {
      setMessage(refs.logError, "Log entry is required.");
      return;
    }

    refs.logSubmit.disabled = true;

    try {
      await requestJson(fetchImpl, "/api/logs", {
        method: "POST",
        body: JSON.stringify({ entry, mission_id: missionId }),
      });
      refs.logEntry.value = "";
      refs.status.textContent = "Captain log entry recorded.";
      await refreshLogs();
    } catch (error) {
      setMessage(refs.logError, error.message || "Failed to record captain log.");
      refs.status.textContent = "Captain log write failed.";
    } finally {
      refs.logSubmit.disabled = false;
    }
  }

  async function saveRunMission() {
    const missionId = refs.runMission.value.trim();
    setMessage(refs.runError, "");

    if (!missionId) {
      setMessage(refs.runError, "Select a mission before running it.");
      return;
    }

    refs.runSubmit.disabled = true;

    try {
      const payload = await requestJson(fetchImpl, `/api/missions/${encodeURIComponent(missionId)}/run`, {
        method: "POST",
      });

      state.lastRunResult = payload;
      refs.runDetails.textContent = renderRunDetails(state.lastRunResult);
      await refreshMissions();
      refs.status.textContent = "Mission run recorded.";
    } catch (error) {
      setMessage(refs.runError, error.message || "Failed to run mission.");
      refs.status.textContent = "Mission run failed.";
    } finally {
      refs.runSubmit.disabled = false;
    }
  }

  async function saveChecklistItem() {
    const missionId = refs.checklistMission.value.trim();
    const label = refs.checklistLabel.value.trim();
    setMessage(refs.checklistError, "");

    if (!missionId) {
      setMessage(refs.checklistError, "Select a mission before adding checklist items.");
      return;
    }

    if (!label) {
      setMessage(refs.checklistError, "Checklist label is required.");
      return;
    }

    refs.checklistSubmit.disabled = true;

    try {
      await requestJson(fetchImpl, "/api/checklist", {
        method: "POST",
        body: JSON.stringify({ mission_id: missionId, label }),
      });
      refs.checklistLabel.value = "";
      refs.status.textContent = "Checklist item added.";
      await refreshChecklist();
    } catch (error) {
      setMessage(refs.checklistError, error.message || "Failed to create checklist item.");
      refs.status.textContent = "Checklist write failed.";
    } finally {
      refs.checklistSubmit.disabled = false;
    }
  }

  async function toggleChecklistItem(id, currentComplete) {
    setMessage(refs.checklistError, "");

    try {
      await requestJson(fetchImpl, `/api/checklist/${encodeURIComponent(id)}/toggle`, {
        method: "PATCH",
        body: JSON.stringify({ is_complete: !currentComplete }),
      });
      refs.status.textContent = "Checklist updated.";
      await refreshChecklist();
    } catch (error) {
      setMessage(refs.checklistError, error.message || "Failed to toggle checklist item.");
      refs.status.textContent = "Checklist toggle failed.";
    }
  }

  function bind() {
    refs.form.addEventListener("submit", (event) => {
      event.preventDefault();
      void saveMission();
    });

    refs.cancel.addEventListener("click", () => {
      resetMissionForm(refs);
      setMessage(refs.formError, "");
      refs.status.textContent = "Create mode restored.";
    });

    refs.list.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }

      const button = target.closest("button[data-edit-id]");
      if (!button) {
        return;
      }

      const missionId = button.getAttribute("data-edit-id");
      if (missionId) {
        editMission(missionId);
      }
    });

    refs.logForm.addEventListener("submit", (event) => {
      event.preventDefault();
      void saveCaptainLog();
    });

    refs.logMission.addEventListener("change", () => {
      void refreshLogs();
    });

    refs.runForm.addEventListener("submit", (event) => {
      event.preventDefault();
      void saveRunMission();
    });

    refs.checklistForm.addEventListener("submit", (event) => {
      event.preventDefault();
      void saveChecklistItem();
    });

    refs.checklistMission.addEventListener("change", () => {
      void refreshChecklist();
    });

    refs.checklistList.addEventListener("click", (event) => {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }

      const button = target.closest("button[data-toggle-id]");
      if (!button) {
        return;
      }

      const checklistId = button.getAttribute("data-toggle-id");
      if (!checklistId) {
        return;
      }

      const currentComplete = button.getAttribute("data-is-complete") === "1";
      void toggleChecklistItem(checklistId, currentComplete);
    });
  }

  return {
    start: async () => {
      resetMissionForm(refs);
      refs.runDetails.textContent = renderRunDetails(state.lastRunResult);
      bind();
      await refreshMissions();
      await refreshLogs();
      await refreshChecklist();
    },
    refreshMissions,
    refreshLogs,
    refreshChecklist,
    saveMission,
    saveCaptainLog,
    saveRunMission,
    saveChecklistItem,
    toggleChecklistItem,
    editMission,
    _state: state,
  };
}

function domRefs(doc) {
  return {
    status: doc.querySelector("#status"),
    heading: doc.querySelector("#form-heading"),
    form: doc.querySelector("#mission-form"),
    missionId: doc.querySelector("#mission-id"),
    title: doc.querySelector("#mission-title"),
    description: doc.querySelector("#mission-description"),
    priority: doc.querySelector("#mission-priority"),
    statusSelect: doc.querySelector("#mission-status"),
    save: doc.querySelector("#mission-save"),
    cancel: doc.querySelector("#mission-cancel"),
    formError: doc.querySelector("#form-error"),
    listLoading: doc.querySelector("#list-loading"),
    listError: doc.querySelector("#list-error"),
    list: doc.querySelector("#mission-list"),
    logForm: doc.querySelector("#log-form"),
    logEntry: doc.querySelector("#log-entry"),
    logMission: doc.querySelector("#log-mission"),
    logSubmit: doc.querySelector("#log-submit"),
    logError: doc.querySelector("#log-error"),
    logLoading: doc.querySelector("#log-loading"),
    logList: doc.querySelector("#log-list"),
    runForm: doc.querySelector("#run-form"),
    runMission: doc.querySelector("#run-mission"),
    runSubmit: doc.querySelector("#run-submit"),
    runError: doc.querySelector("#run-error"),
    runDetails: doc.querySelector("#run-details"),
    checklistForm: doc.querySelector("#checklist-form"),
    checklistMission: doc.querySelector("#checklist-mission"),
    checklistLabel: doc.querySelector("#checklist-label"),
    checklistSubmit: doc.querySelector("#checklist-submit"),
    checklistError: doc.querySelector("#checklist-error"),
    checklistLoading: doc.querySelector("#checklist-loading"),
    checklistList: doc.querySelector("#checklist-list"),
  };
}

function bootstrapInBrowser() {
  if (typeof document === "undefined") {
    return;
  }

  const refs = domRefs(document);
  const required = [
    refs.status,
    refs.heading,
    refs.form,
    refs.missionId,
    refs.title,
    refs.description,
    refs.priority,
    refs.statusSelect,
    refs.save,
    refs.cancel,
    refs.formError,
    refs.listLoading,
    refs.listError,
    refs.list,
    refs.logForm,
    refs.logEntry,
    refs.logMission,
    refs.logSubmit,
    refs.logError,
    refs.logLoading,
    refs.logList,
    refs.runForm,
    refs.runMission,
    refs.runSubmit,
    refs.runError,
    refs.runDetails,
    refs.checklistForm,
    refs.checklistMission,
    refs.checklistLabel,
    refs.checklistSubmit,
    refs.checklistError,
    refs.checklistLoading,
    refs.checklistList,
  ];

  if (required.some((item) => !item)) {
    return;
  }

  const app = createMissionBoardApp({
    refs: {
      status: refs.status,
      heading: refs.heading,
      form: refs.form,
      missionId: refs.missionId,
      title: refs.title,
      description: refs.description,
      priority: refs.priority,
      statusField: refs.statusSelect,
      save: refs.save,
      cancel: refs.cancel,
      formError: refs.formError,
      listLoading: refs.listLoading,
      listError: refs.listError,
      list: refs.list,
      logForm: refs.logForm,
      logEntry: refs.logEntry,
      logMission: refs.logMission,
      logSubmit: refs.logSubmit,
      logError: refs.logError,
      logLoading: refs.logLoading,
      logList: refs.logList,
      runForm: refs.runForm,
      runMission: refs.runMission,
      runSubmit: refs.runSubmit,
      runError: refs.runError,
      runDetails: refs.runDetails,
      checklistForm: refs.checklistForm,
      checklistMission: refs.checklistMission,
      checklistLabel: refs.checklistLabel,
      checklistSubmit: refs.checklistSubmit,
      checklistError: refs.checklistError,
      checklistLoading: refs.checklistLoading,
      checklistList: refs.checklistList,
    },
  });

  void app.start();
}

bootstrapInBrowser();
