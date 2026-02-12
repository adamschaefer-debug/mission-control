import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import {
  createChecklistItem,
  createMission,
  createApiServer,
  getChecklistItem,
  getDb,
  initDb,
} from "../index.js";

describe("mission-control API", () => {
  let baseUrl = "";
  const server = createApiServer();

  before(async () => {
    initDb(":memory:");
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    getDb().close();
  });

  it("supports create/edit/list missions", async () => {
    const createdResponse = await fetch(`${baseUrl}/api/missions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Dock Supply Shuttle", priority: "high" }),
    });

    assert.equal(createdResponse.status, 201);
    const createdJson = (await createdResponse.json()) as { mission: { id: string; status: string; title: string } };
    assert.equal(createdJson.mission.title, "Dock Supply Shuttle");
    assert.equal(createdJson.mission.status, "planned");

    const listResponse = await fetch(`${baseUrl}/api/missions`);
    assert.equal(listResponse.status, 200);
    const listJson = (await listResponse.json()) as { missions: Array<{ id: string }> };
    assert.ok(listJson.missions.some((mission) => mission.id === createdJson.mission.id));

    const patchResponse = await fetch(`${baseUrl}/api/missions/${createdJson.mission.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "blocked", title: "Dock Supply Shuttle (delayed)" }),
    });
    assert.equal(patchResponse.status, 200);

    const patchedJson = (await patchResponse.json()) as { mission: { status: string; title: string } };
    assert.equal(patchedJson.mission.status, "blocked");
    assert.equal(patchedJson.mission.title, "Dock Supply Shuttle (delayed)");
  });

  it("supports add/list captain log entries", async () => {
    const mission = createMission({ title: "Log Target" });

    const createLogResponse = await fetch(`${baseUrl}/api/logs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mission_id: mission.id, entry: "Entered lunar transfer trajectory" }),
    });

    assert.equal(createLogResponse.status, 201);

    const listLogsResponse = await fetch(`${baseUrl}/api/logs?missionId=${encodeURIComponent(mission.id)}`);
    assert.equal(listLogsResponse.status, 200);

    const logsJson = (await listLogsResponse.json()) as { logs: Array<{ entry: string; mission_id: string }> };
    assert.ok(logsJson.logs.some((log) => log.entry === "Entered lunar transfer trajectory" && log.mission_id === mission.id));
  });

  it("supports list/toggle checklist items", async () => {
    const mission = createMission({ title: "Checklist API Mission" });
    const checklistItem = createChecklistItem({ mission_id: mission.id, label: "Main engines preheated" });

    const listResponse = await fetch(`${baseUrl}/api/checklist?missionId=${encodeURIComponent(mission.id)}`);
    assert.equal(listResponse.status, 200);

    const listJson = (await listResponse.json()) as { items: Array<{ id: string }> };
    assert.ok(listJson.items.some((item) => item.id === checklistItem.id));

    const toggleResponse = await fetch(`${baseUrl}/api/checklist/${checklistItem.id}/toggle`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ is_complete: true }),
    });

    assert.equal(toggleResponse.status, 200);
    const toggledJson = (await toggleResponse.json()) as { item: { is_complete: number } };
    assert.equal(toggledJson.item.is_complete, 1);

    const reloaded = getChecklistItem(checklistItem.id);
    assert.ok(reloaded);
    assert.equal(reloaded.is_complete, 1);
  });

  it("supports Run Mission and returns updated mission/run response", async () => {
    const mission = createMission({ title: "Run API Mission", status: "planned" });

    const runResponse = await fetch(`${baseUrl}/api/missions/${mission.id}/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
    });

    assert.equal(runResponse.status, 200);

    const runJson = (await runResponse.json()) as {
      mission: { id: string; status: string };
      run: { mission_id: string; from_status: string; to_status: string; triggered_at: string };
    };

    assert.equal(runJson.mission.id, mission.id);
    assert.equal(runJson.mission.status, "active");
    assert.equal(runJson.run.mission_id, mission.id);
    assert.equal(runJson.run.from_status, "planned");
    assert.equal(runJson.run.to_status, "active");
    assert.ok(runJson.run.triggered_at);
  });

  it("returns consistent 400 validation errors for bad input", async () => {
    const badMission = await fetch(`${baseUrl}/api/missions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "", priority: "urgent" }),
    });

    assert.equal(badMission.status, 400);
    const badMissionJson = (await badMission.json()) as { error: string };
    assert.ok(badMissionJson.error.length > 0);

    const badChecklistToggle = await fetch(`${baseUrl}/api/checklist/not-real/toggle`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ is_complete: "yes" }),
    });

    assert.equal(badChecklistToggle.status, 400);
    const badChecklistJson = (await badChecklistToggle.json()) as { error: string };
    assert.ok(badChecklistJson.error.includes("is_complete"));
  });
});
