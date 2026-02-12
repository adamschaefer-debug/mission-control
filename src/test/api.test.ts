import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createMission, createApiServer, getChecklistItem, getDb, initDb } from "../index.js";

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

  it("supports create/edit/list missions with filtering + deterministic priority ordering", async () => {
    const mediumResponse = await fetch(`${baseUrl}/api/missions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Dock Supply Shuttle", priority: "medium" }),
    });
    const criticalResponse = await fetch(`${baseUrl}/api/missions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Emergency Hull Patch", priority: "critical" }),
    });

    assert.equal(mediumResponse.status, 201);
    assert.equal(criticalResponse.status, 201);

    const mediumMission = (await mediumResponse.json()) as { mission: { id: string; status: string; title: string } };
    const criticalMission = (await criticalResponse.json()) as { mission: { id: string; status: string; title: string } };

    assert.equal(mediumMission.mission.status, "planned");

    const listResponse = await fetch(`${baseUrl}/api/missions`);
    assert.equal(listResponse.status, 200);
    const listJson = (await listResponse.json()) as { missions: Array<{ id: string }> };

    const missionIdsInOrder = listJson.missions.map((mission) => mission.id);
    assert.ok(missionIdsInOrder.indexOf(criticalMission.mission.id) < missionIdsInOrder.indexOf(mediumMission.mission.id));

    const patchResponse = await fetch(`${baseUrl}/api/missions/${mediumMission.mission.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "blocked", title: "Dock Supply Shuttle (delayed)" }),
    });
    assert.equal(patchResponse.status, 200);

    const patchedJson = (await patchResponse.json()) as { mission: { status: string; title: string } };
    assert.equal(patchedJson.mission.status, "blocked");
    assert.equal(patchedJson.mission.title, "Dock Supply Shuttle (delayed)");

    const filteredResponse = await fetch(`${baseUrl}/api/missions?status=blocked`);
    assert.equal(filteredResponse.status, 200);
    const filteredJson = (await filteredResponse.json()) as { missions: Array<{ id: string; status: string }> };
    assert.deepEqual(
      filteredJson.missions.map((mission) => mission.id),
      [mediumMission.mission.id],
    );
    assert.ok(filteredJson.missions.every((mission) => mission.status === "blocked"));
  });

  it("supports add/list captain log entries with mission-scoped + global retrieval", async () => {
    const mission = createMission({ title: "Log Target" });

    const missionLogResponse = await fetch(`${baseUrl}/api/logs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mission_id: mission.id, entry: "Entered lunar transfer trajectory" }),
    });

    const globalLogResponse = await fetch(`${baseUrl}/api/logs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ entry: "General station status nominal" }),
    });

    assert.equal(missionLogResponse.status, 201);
    assert.equal(globalLogResponse.status, 201);

    const listMissionLogsResponse = await fetch(`${baseUrl}/api/logs?missionId=${encodeURIComponent(mission.id)}`);
    assert.equal(listMissionLogsResponse.status, 200);

    const missionLogsJson = (await listMissionLogsResponse.json()) as { logs: Array<{ entry: string; mission_id: string | null }> };
    assert.ok(missionLogsJson.logs.every((log) => log.mission_id === mission.id));

    const listGlobalLogsResponse = await fetch(`${baseUrl}/api/logs`);
    assert.equal(listGlobalLogsResponse.status, 200);
    const globalLogsJson = (await listGlobalLogsResponse.json()) as { logs: Array<{ entry: string; mission_id: string | null }> };

    assert.ok(globalLogsJson.logs.some((log) => log.entry === "Entered lunar transfer trajectory" && log.mission_id === mission.id));
    assert.ok(globalLogsJson.logs.some((log) => log.entry === "General station status nominal" && log.mission_id === null));
  });

  it("supports create/list/toggle checklist items", async () => {
    const mission = createMission({ title: "Checklist API Mission" });

    const createResponse = await fetch(`${baseUrl}/api/checklist`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mission_id: mission.id, label: "Main engines preheated" }),
    });

    assert.equal(createResponse.status, 201);
    const createdJson = (await createResponse.json()) as { item: { id: string } };

    const listResponse = await fetch(`${baseUrl}/api/checklist?missionId=${encodeURIComponent(mission.id)}`);
    assert.equal(listResponse.status, 200);

    const listJson = (await listResponse.json()) as { items: Array<{ id: string }> };
    assert.ok(listJson.items.some((item) => item.id === createdJson.item.id));

    const toggleResponse = await fetch(`${baseUrl}/api/checklist/${createdJson.item.id}/toggle`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ is_complete: true }),
    });

    assert.equal(toggleResponse.status, 200);
    const toggledJson = (await toggleResponse.json()) as { item: { is_complete: number } };
    assert.equal(toggledJson.item.is_complete, 1);

    const reloaded = getChecklistItem(createdJson.item.id);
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

  it("serves SPA shell, static assets, and preserves API routing", async () => {
    const shellResponse = await fetch(`${baseUrl}/`);
    assert.equal(shellResponse.status, 200);
    assert.match(shellResponse.headers.get("content-type") ?? "", /text\/html/);
    const shellHtml = await shellResponse.text();
    assert.match(shellHtml, /Mission Control Command Deck/);

    const cssResponse = await fetch(`${baseUrl}/styles.css`);
    assert.equal(cssResponse.status, 200);
    assert.match(cssResponse.headers.get("content-type") ?? "", /text\/css/);

    const appResponse = await fetch(`${baseUrl}/app.js`);
    assert.equal(appResponse.status, 200);
    assert.match(appResponse.headers.get("content-type") ?? "text/javascript", /(text|application)\/javascript/);

    const deepLinkResponse = await fetch(`${baseUrl}/missions/alpha-1`);
    assert.equal(deepLinkResponse.status, 200);
    assert.match(deepLinkResponse.headers.get("content-type") ?? "", /text\/html/);
    const deepLinkHtml = await deepLinkResponse.text();
    assert.match(deepLinkHtml, /Mission Control Command Deck/);

    const apiResponse = await fetch(`${baseUrl}/api/missions`);
    assert.equal(apiResponse.status, 200);
    const apiJson = (await apiResponse.json()) as { missions: unknown[] };
    assert.ok(Array.isArray(apiJson.missions));
  });

  it("returns consistent JSON errors for validation and not-found cases", async () => {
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

    const missingMissionPatch = await fetch(`${baseUrl}/api/missions/missing-id`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "blocked" }),
    });

    assert.equal(missingMissionPatch.status, 404);
    const missingMissionPatchJson = (await missingMissionPatch.json()) as { error: string };
    assert.equal(missingMissionPatchJson.error, "mission not found");

    const checklistUnknownMission = await fetch(`${baseUrl}/api/checklist`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mission_id: "missing-id", label: "No-op" }),
    });

    assert.equal(checklistUnknownMission.status, 404);
    const checklistUnknownMissionJson = (await checklistUnknownMission.json()) as { error: string };
    assert.equal(checklistUnknownMissionJson.error, "mission not found");
  });
});
