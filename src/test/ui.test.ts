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
  assert.match(refs.status.textContent, /Loaded 1 mission/);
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
    fetchImpl: async () => {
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
