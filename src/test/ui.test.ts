import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

type Listener = (event: { preventDefault: () => void; target?: unknown }) => void;

class FakeElement {
  public value = "";
  public textContent = "";
  public innerHTML = "";
  public hidden = false;
  public disabled = false;
  private listeners = new Map<string, Listener[]>();

  addEventListener(type: string, listener: Listener): void {
    const entries = this.listeners.get(type) ?? [];
    entries.push(listener);
    this.listeners.set(type, entries);
  }

  emit(type: string): void {
    const entries = this.listeners.get(type) ?? [];
    for (const listener of entries) {
      listener({ preventDefault: () => undefined, target: this });
    }
  }

  focus(): void {
    // no-op for test doubles
  }
}

interface Mission {
  id: string;
  title: string;
  description: string | null;
  priority: string;
  status: string;
}

function createRefs() {
  return {
    status: new FakeElement(),
    heading: new FakeElement(),
    form: new FakeElement(),
    missionId: new FakeElement(),
    title: new FakeElement(),
    description: new FakeElement(),
    priority: new FakeElement(),
    statusField: new FakeElement(),
    save: new FakeElement(),
    cancel: new FakeElement(),
    formError: new FakeElement(),
    listLoading: new FakeElement(),
    listError: new FakeElement(),
    list: new FakeElement(),
    logForm: new FakeElement(),
    logEntry: new FakeElement(),
    logMission: new FakeElement(),
    logSubmit: new FakeElement(),
    logError: new FakeElement(),
    logLoading: new FakeElement(),
    logList: new FakeElement(),
    runForm: new FakeElement(),
    runMission: new FakeElement(),
    runSubmit: new FakeElement(),
    runError: new FakeElement(),
    runDetails: new FakeElement(),
    checklistForm: new FakeElement(),
    checklistMission: new FakeElement(),
    checklistLabel: new FakeElement(),
    checklistSubmit: new FakeElement(),
    checklistError: new FakeElement(),
    checklistLoading: new FakeElement(),
    checklistList: new FakeElement(),
  };
}

async function loadAppModule() {
  const moduleUrl = pathToFileURL(path.resolve(process.cwd(), "public/app.js")).href;
  return import(moduleUrl);
}

test("mission board app loads and renders mission cards", async () => {
  const refs = createRefs();
  const missions: Mission[] = [
    { id: "m1", title: "Alpha", description: "First", priority: "high", status: "planned" },
  ];

  const { createMissionBoardApp } = await loadAppModule();
  const app = createMissionBoardApp({
    refs,
    fetchImpl: async () => ({ ok: true, json: async () => ({ missions }) }),
  });

  await app.start();

  assert.match(refs.list.innerHTML, /Alpha/);
  assert.match(refs.list.innerHTML, /high/);
  assert.match(refs.list.innerHTML, /planned/);
  assert.equal(refs.listError.hidden, true);
});

test("mission board validates create and then posts mission", async () => {
  const refs = createRefs();
  const calls: Array<{ path: string; method: string; body?: string }> = [];

  const { createMissionBoardApp } = await loadAppModule();
  const app = createMissionBoardApp({
    refs,
    fetchImpl: async (requestPath: string, init?: RequestInit) => {
      calls.push({
        path: requestPath,
        method: init?.method ?? "GET",
        body: typeof init?.body === "string" ? init.body : undefined,
      });

      if (requestPath === "/api/missions" && (init?.method ?? "GET") === "POST") {
        return { ok: true, json: async () => ({ mission: { id: "m2" } }) };
      }

      return {
        ok: true,
        json: async () => ({ missions: [{ id: "m2", title: "New Mission", description: "Ship launch", priority: "critical", status: "planned" }] }),
      };
    },
  });

  await app.start();
  refs.title.value = "New Mission";
  refs.description.value = "Ship launch";
  refs.priority.value = "critical";
  refs.statusField.value = "planned";

  await app.saveMission();

  const postCall = calls.find((call) => call.path === "/api/missions" && call.method === "POST");
  assert.ok(postCall, "expected mission create API call");
  assert.match(postCall?.body ?? "", /"title":"New Mission"/);
  assert.match(refs.list.innerHTML, /New Mission/);
});

test("mission board edit flow patches mission and refreshes list", async () => {
  const refs = createRefs();

  let missions: Mission[] = [
    { id: "m1", title: "Alpha", description: "First", priority: "medium", status: "planned" },
  ];

  const calls: Array<{ path: string; method: string }> = [];

  const { createMissionBoardApp } = await loadAppModule();
  const app = createMissionBoardApp({
    refs,
    fetchImpl: async (requestPath: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ path: requestPath, method });

      if (requestPath === "/api/missions/m1" && method === "PATCH") {
        missions = [{ ...missions[0], title: "Alpha Prime", status: "active", priority: "high" }];
        return { ok: true, json: async () => ({ mission: missions[0] }) };
      }

      return { ok: true, json: async () => ({ missions }) };
    },
  });

  await app.start();
  app.editMission("m1");
  refs.title.value = "Alpha Prime";
  refs.priority.value = "high";
  refs.statusField.value = "active";

  await app.saveMission();

  assert.ok(calls.some((call) => call.path === "/api/missions/m1" && call.method === "PATCH"));
  assert.match(refs.list.innerHTML, /Alpha Prime/);
  assert.match(refs.list.innerHTML, /active/);
});

test("mission board shows recoverable load error", async () => {
  const refs = createRefs();
  let attempt = 0;

  const { createMissionBoardApp } = await loadAppModule();
  const app = createMissionBoardApp({
    refs,
    fetchImpl: async (requestPath: string) => {
      if (requestPath.startsWith("/api/logs")) {
        return { ok: true, json: async () => ({ logs: [] }) };
      }

      attempt += 1;
      if (attempt === 1) {
        return { ok: false, status: 500, json: async () => ({ error: "boom" }) };
      }
      return { ok: true, json: async () => ({ missions: [] }) };
    },
  });

  await app.start();
  assert.equal(refs.listError.hidden, false);
  assert.match(refs.listError.textContent, /boom/);

  await app.refreshMissions();
  assert.equal(refs.listError.hidden, true);
  assert.match(refs.status.textContent, /Loaded 0 missions/);
});

test("captain log panel posts entries and renders mission scoped history", async () => {
  const refs = createRefs();
  refs.logMission.value = "m1";

  const calls: Array<{ path: string; method: string; body?: string }> = [];

  const { createMissionBoardApp } = await loadAppModule();
  const app = createMissionBoardApp({
    refs,
    fetchImpl: async (requestPath: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({
        path: requestPath,
        method,
        body: typeof init?.body === "string" ? init.body : undefined,
      });

      if (requestPath === "/api/missions") {
        return {
          ok: true,
          json: async () => ({ missions: [{ id: "m1", title: "Alpha", description: null, priority: "high", status: "planned" }] }),
        };
      }

      if (requestPath === "/api/logs" && method === "POST") {
        return { ok: true, json: async () => ({ log: { id: "l3" } }) };
      }

      if (requestPath === "/api/logs" || requestPath === "/api/logs?missionId=m1") {
        return {
          ok: true,
          json: async () => ({
            logs: [
              { id: "l2", mission_id: "m1", entry: "Second", created_at: "2026-02-11T22:00:00.000Z" },
              { id: "l1", mission_id: "m1", entry: "First", created_at: "2026-02-11T21:00:00.000Z" },
            ],
          }),
        };
      }

      return { ok: true, json: async () => ({ logs: [] }) };
    },
  });

  await app.start();
  refs.logEntry.value = "Warp jump complete";

  await app.saveCaptainLog();

  const postCall = calls.find((call) => call.path === "/api/logs" && call.method === "POST");
  assert.ok(postCall, "expected captain log create API call");
  assert.match(postCall?.body ?? "", /"entry":"Warp jump complete"/);
  assert.match(postCall?.body ?? "", /"mission_id":"m1"/);
  assert.match(refs.logList.innerHTML, /Second/);
  assert.match(refs.logList.innerHTML, /First/);
  assert.ok(refs.logList.innerHTML.indexOf("Second") < refs.logList.innerHTML.indexOf("First"));
});

test("captain log panel shows validation and API errors", async () => {
  const refs = createRefs();

  const { createMissionBoardApp } = await loadAppModule();
  const app = createMissionBoardApp({
    refs,
    fetchImpl: async (requestPath: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (requestPath === "/api/missions") {
        return { ok: true, json: async () => ({ missions: [] }) };
      }
      if (requestPath === "/api/logs" && method === "POST") {
        return { ok: false, status: 400, json: async () => ({ error: "entry is required" }) };
      }
      if (requestPath.startsWith("/api/checklist")) {
        return { ok: true, json: async () => ({ checklist: [] }) };
      }
      return { ok: true, json: async () => ({ logs: [] }) };
    },
  });

  await app.start();

  await app.saveCaptainLog();
  assert.equal(refs.logError.hidden, false);
  assert.match(refs.logError.textContent, /Log entry is required/);

  refs.logEntry.value = "   ";
  await app.saveCaptainLog();
  assert.match(refs.logError.textContent, /Log entry is required/);

  refs.logEntry.value = "Attempted write";
  await app.saveCaptainLog();
  assert.match(refs.logError.textContent, /entry is required/);
  assert.match(refs.status.textContent, /Captain log write failed/);
});

test("launch checklist panel creates and toggles items with stable ordering", async () => {
  const refs = createRefs();
  const calls: Array<{ path: string; method: string; body?: string }> = [];

  let checklist = [
    { id: "c1", mission_id: "m1", label: "Fuel valves", sort_order: 0, is_complete: 0 },
    { id: "c2", mission_id: "m1", label: "Comms check", sort_order: 1, is_complete: 1 },
  ];

  const { createMissionBoardApp } = await loadAppModule();
  const app = createMissionBoardApp({
    refs,
    fetchImpl: async (requestPath: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ path: requestPath, method, body: typeof init?.body === "string" ? init.body : undefined });

      if (requestPath === "/api/missions") {
        return { ok: true, json: async () => ({ missions: [{ id: "m1", title: "Alpha", description: null, priority: "high", status: "planned" }] }) };
      }

      if (requestPath === "/api/checklist" && method === "POST") {
        checklist = [...checklist, { id: "c3", mission_id: "m1", label: "Seal hatch", sort_order: 2, is_complete: 0 }];
        return { ok: true, json: async () => ({ checklist_item: checklist[2] }) };
      }

      if (requestPath === "/api/checklist/c1/toggle" && method === "PATCH") {
        checklist = checklist.map((item) => (item.id === "c1" ? { ...item, is_complete: 1 } : item));
        return { ok: true, json: async () => ({ checklist_item: checklist[0] }) };
      }

      if (requestPath === "/api/checklist?missionId=m1") {
        return { ok: true, json: async () => ({ checklist }) };
      }

      if (requestPath.startsWith("/api/logs")) {
        return { ok: true, json: async () => ({ logs: [] }) };
      }

      return { ok: true, json: async () => ({ checklist: [] }) };
    },
  });

  await app.start();
  refs.checklistMission.value = "m1";
  await app.refreshChecklist();

  refs.checklistLabel.value = "Seal hatch";
  await app.saveChecklistItem();

  const checklistCreate = calls.find((call) => call.path === "/api/checklist" && call.method === "POST");
  assert.ok(checklistCreate, "expected checklist create API call");
  assert.match(checklistCreate?.body ?? "", /"mission_id":"m1"/);
  assert.match(checklistCreate?.body ?? "", /"label":"Seal hatch"/);

  await app.toggleChecklistItem("c1", false);

  const checklistToggle = calls.find((call) => call.path === "/api/checklist/c1/toggle" && call.method === "PATCH");
  assert.ok(checklistToggle, "expected checklist toggle API call");
  assert.match(checklistToggle?.body ?? "", /"is_complete":true/);

  assert.match(refs.checklistList.innerHTML, /Fuel valves/);
  assert.match(refs.checklistList.innerHTML, /Comms check/);
  assert.match(refs.checklistList.innerHTML, /Seal hatch/);
  assert.ok(refs.checklistList.innerHTML.indexOf("Fuel valves") < refs.checklistList.innerHTML.indexOf("Comms check"));
  assert.ok(refs.checklistList.innerHTML.indexOf("Comms check") < refs.checklistList.innerHTML.indexOf("Seal hatch"));
  assert.match(refs.checklistList.innerHTML, /Mark Incomplete/);
});

test("run mission panel posts run action, updates status, and shows transition details", async () => {
  const refs = createRefs();
  refs.runMission.value = "m1";

  const calls: Array<{ path: string; method: string }> = [];

  const { createMissionBoardApp } = await loadAppModule();
  const app = createMissionBoardApp({
    refs,
    fetchImpl: async (requestPath: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ path: requestPath, method });

      if (requestPath === "/api/missions") {
        return {
          ok: true,
          json: async () => ({
            missions: [{ id: "m1", title: "Alpha", description: null, priority: "high", status: method === "GET" && calls.some((call) => call.path === "/api/missions/m1/run") ? "active" : "planned" }],
          }),
        };
      }

      if (requestPath === "/api/missions/m1/run" && method === "POST") {
        return {
          ok: true,
          json: async () => ({
            mission: { id: "m1", title: "Alpha", status: "active", updated_at: "2026-02-11T22:32:00.000Z" },
            run: { id: "r1", mission_id: "m1", from_status: "planned", to_status: "active", triggered_at: "2026-02-11T22:32:00.000Z" },
          }),
        };
      }

      if (requestPath.startsWith("/api/logs")) {
        return { ok: true, json: async () => ({ logs: [] }) };
      }

      if (requestPath.startsWith("/api/checklist")) {
        return { ok: true, json: async () => ({ checklist: [] }) };
      }

      return { ok: true, json: async () => ({}) };
    },
  });

  await app.start();
  await app.saveRunMission();

  assert.ok(calls.some((call) => call.path === "/api/missions/m1/run" && call.method === "POST"));
  assert.match(refs.runDetails.textContent, /Transition: planned → active/);
  assert.match(refs.status.textContent, /Mission run recorded/);
  assert.match(refs.list.innerHTML, /active/);
});

test("run mission panel shows validation and API errors without disrupting checklist", async () => {
  const refs = createRefs();

  const { createMissionBoardApp } = await loadAppModule();
  const app = createMissionBoardApp({
    refs,
    fetchImpl: async (requestPath: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (requestPath === "/api/missions") {
        return {
          ok: true,
          json: async () => ({ missions: [{ id: "m1", title: "Alpha", description: null, priority: "high", status: "planned" }] }),
        };
      }
      if (requestPath === "/api/missions/m1/run" && method === "POST") {
        return { ok: false, status: 400, json: async () => ({ error: "mission cannot run" }) };
      }
      if (requestPath.startsWith("/api/logs")) {
        return { ok: true, json: async () => ({ logs: [] }) };
      }
      if (requestPath.startsWith("/api/checklist")) {
        return { ok: true, json: async () => ({ checklist: [] }) };
      }
      return { ok: true, json: async () => ({}) };
    },
  });

  await app.start();

  await app.saveRunMission();
  assert.match(refs.runError.textContent, /Select a mission/);

  refs.runMission.value = "m1";
  await app.saveRunMission();
  assert.match(refs.runError.textContent, /mission cannot run/);
  assert.match(refs.status.textContent, /Mission run failed/);
  assert.match(refs.checklistList.innerHTML, /Select a mission to view its launch checklist/);
});

test("launch checklist panel validates required fields and surfaces API errors", async () => {
  const refs = createRefs();

  const { createMissionBoardApp } = await loadAppModule();
  const app = createMissionBoardApp({
    refs,
    fetchImpl: async (requestPath: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (requestPath === "/api/missions") {
        return { ok: true, json: async () => ({ missions: [{ id: "m1", title: "Alpha", description: null, priority: "high", status: "planned" }] }) };
      }
      if (requestPath === "/api/checklist" && method === "POST") {
        return { ok: false, status: 400, json: async () => ({ error: "label is required" }) };
      }
      if (requestPath.startsWith("/api/checklist")) {
        return { ok: true, json: async () => ({ checklist: [] }) };
      }
      if (requestPath.startsWith("/api/logs")) {
        return { ok: true, json: async () => ({ logs: [] }) };
      }
      return { ok: true, json: async () => ({}) };
    },
  });

  await app.start();

  await app.saveChecklistItem();
  assert.match(refs.checklistError.textContent, /Select a mission/);

  refs.checklistMission.value = "m1";
  await app.saveChecklistItem();
  assert.match(refs.checklistError.textContent, /Checklist label is required/);

  refs.checklistLabel.value = "Ignition";
  await app.saveChecklistItem();
  assert.match(refs.checklistError.textContent, /label is required/);
  assert.match(refs.status.textContent, /Checklist write failed/);
});
