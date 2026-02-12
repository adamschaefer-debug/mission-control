import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import {
  createApiServer,
  createProject,
  createTask,
  getDb,
  initDb,
  listChecklistItems,
  listCaptainLogs,
  listMissionRuns,
  listMissions,
  listTasks,
} from "../index.js";

describe("command deck end-to-end local journey", () => {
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

  it("supports complete mission flow with persisted results and no project/task regressions", async () => {
    const createMissionResponse = await fetch(`${baseUrl}/api/missions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "Crewed Mars Transfer",
        description: "Assemble and launch transfer vehicle",
        priority: "critical",
        status: "planned",
      }),
    });
    assert.equal(createMissionResponse.status, 201);

    const createdMission = (await createMissionResponse.json()) as {
      mission: { id: string; title: string; status: string; priority: string; description: string | null };
    };

    const editMissionResponse = await fetch(`${baseUrl}/api/missions/${createdMission.mission.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "blocked", description: "Awaiting docking clearance" }),
    });
    assert.equal(editMissionResponse.status, 200);

    const editedMission = (await editMissionResponse.json()) as { mission: { status: string; description: string | null } };
    assert.equal(editedMission.mission.status, "blocked");
    assert.equal(editedMission.mission.description, "Awaiting docking clearance");

    const createLogResponse = await fetch(`${baseUrl}/api/logs`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mission_id: createdMission.mission.id, entry: "Docking corridor calibrated" }),
    });
    assert.equal(createLogResponse.status, 201);

    const createChecklistResponse = await fetch(`${baseUrl}/api/checklist`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mission_id: createdMission.mission.id, label: "Confirm fuel-line pressure" }),
    });
    assert.equal(createChecklistResponse.status, 201);

    const checklistCreateJson = (await createChecklistResponse.json()) as { item: { id: string; is_complete: number } };
    assert.equal(checklistCreateJson.item.is_complete, 0);

    const toggleChecklistResponse = await fetch(`${baseUrl}/api/checklist/${checklistCreateJson.item.id}/toggle`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ is_complete: true }),
    });
    assert.equal(toggleChecklistResponse.status, 200);

    const runMissionResponse = await fetch(`${baseUrl}/api/missions/${createdMission.mission.id}/run`, {
      method: "POST",
      headers: { "content-type": "application/json" },
    });
    assert.equal(runMissionResponse.status, 200);

    const runMissionJson = (await runMissionResponse.json()) as {
      mission: { id: string; status: string };
      run: { mission_id: string; from_status: string; to_status: string; triggered_at: string };
    };

    assert.equal(runMissionJson.mission.id, createdMission.mission.id);
    assert.equal(runMissionJson.mission.status, "active");
    assert.equal(runMissionJson.run.from_status, "blocked");
    assert.equal(runMissionJson.run.to_status, "active");
    assert.ok(runMissionJson.run.triggered_at);

    const missionListResponse = await fetch(`${baseUrl}/api/missions`);
    assert.equal(missionListResponse.status, 200);
    const missionListJson = (await missionListResponse.json()) as { missions: Array<{ id: string; status: string }> };
    assert.ok(missionListJson.missions.some((mission) => mission.id === createdMission.mission.id && mission.status === "active"));

    const logsResponse = await fetch(`${baseUrl}/api/logs?missionId=${encodeURIComponent(createdMission.mission.id)}`);
    assert.equal(logsResponse.status, 200);
    const logsJson = (await logsResponse.json()) as { logs: Array<{ entry: string; mission_id: string | null }> };
    assert.ok(logsJson.logs.some((log) => log.entry === "Docking corridor calibrated" && log.mission_id === createdMission.mission.id));

    const checklistResponse = await fetch(`${baseUrl}/api/checklist?missionId=${encodeURIComponent(createdMission.mission.id)}`);
    assert.equal(checklistResponse.status, 200);
    const checklistJson = (await checklistResponse.json()) as { items: Array<{ id: string; is_complete: number }> };
    assert.ok(checklistJson.items.some((item) => item.id === checklistCreateJson.item.id && item.is_complete === 1));

    const persistedMission = listMissions().find((mission) => mission.id === createdMission.mission.id);
    assert.ok(persistedMission);
    assert.equal(persistedMission?.status, "active");

    const persistedLogs = listCaptainLogs(createdMission.mission.id);
    assert.ok(persistedLogs.some((log) => log.entry === "Docking corridor calibrated"));

    const persistedChecklist = listChecklistItems(createdMission.mission.id);
    assert.ok(persistedChecklist.some((item) => item.id === checklistCreateJson.item.id && item.is_complete === 1));

    const persistedRuns = listMissionRuns(createdMission.mission.id);
    assert.ok(persistedRuns.some((run) => run.from_status === "blocked" && run.to_status === "active"));

    const project = createProject({ name: "Legacy Project Surface" });
    const legacyTask = createTask({ project_id: project.id, title: "Keep old flows stable", type: "feature" });
    const listedLegacyTasks = listTasks(project.id);

    assert.equal(listedLegacyTasks.length, 1);
    assert.equal(listedLegacyTasks[0].id, legacyTask.id);
    assert.equal(listedLegacyTasks[0].status, "in_definition");
  });
});
