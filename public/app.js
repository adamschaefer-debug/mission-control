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

export function createMissionBoardApp({ refs, fetchImpl = fetch }) {
  const state = { missions: [] };

  async function refreshMissions() {
    refs.listLoading.hidden = false;
    setMessage(refs.listError, "");

    try {
      const payload = await requestJson(fetchImpl, "/api/missions");
      state.missions = payload.missions || [];
      refs.list.innerHTML = renderMissionList(state.missions);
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
    } catch (error) {
      setMessage(refs.formError, error.message || "Failed to save mission.");
      refs.status.textContent = "Mission save failed.";
    } finally {
      setBusy(refs, false);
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
  }

  return {
    start: async () => {
      resetMissionForm(refs);
      bind();
      await refreshMissions();
    },
    refreshMissions,
    saveMission,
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
    },
  });

  void app.start();
}

bootstrapInBrowser();
