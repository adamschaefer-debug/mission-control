import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import {
  initDb,
  getDb,
  createProject,
  getProject,
  listProjects,
  updateProject,
  createTask,
  getTask,
  listTasks,
  updateTask,
  reorderTask,
  createMission,
  getMission,
  listMissions,
  updateMission,
  runMission,
  listMissionRuns,
  createCaptainLog,
  getCaptainLog,
  listCaptainLogs,
  createChecklistItem,
  getChecklistItem,
  listChecklistItems,
  toggleChecklistItem,
} from "../db/index.js";

describe("mission-control DAL", () => {
  before(() => {
    initDb(":memory:");
  });

  after(() => {
    getDb().close();
  });

  let projectId: string;

  describe("projects", () => {
    it("creates a project", () => {
      const p = createProject({ name: "Test Project", description: "A test", tech_stack: "TS" });
      assert.ok(p.id);
      assert.equal(p.name, "Test Project");
      projectId = p.id;
    });

    it("gets a project by id", () => {
      const p = getProject(projectId);
      assert.ok(p);
      assert.equal(p.name, "Test Project");
    });

    it("lists projects", () => {
      const list = listProjects();
      assert.ok(list.length >= 1);
    });

    it("updates a project", () => {
      const p = updateProject(projectId, { name: "Updated Project" });
      assert.ok(p);
      assert.equal(p.name, "Updated Project");
    });

    it("returns undefined for missing project", () => {
      assert.equal(getProject("nonexistent"), undefined);
    });
  });

  describe("tasks", () => {
    it("creates tasks with auto sort_order", () => {
      const t1 = createTask({ project_id: projectId, title: "Task A", type: "feature" });
      const t2 = createTask({ project_id: projectId, title: "Task B", type: "bugfix" });
      const t3 = createTask({ project_id: projectId, title: "Task C", type: "security-audit" });
      assert.equal(t1.sort_order, 0);
      assert.equal(t2.sort_order, 1);
      assert.equal(t3.sort_order, 2);
    });

    it("gets a task by id", () => {
      const tasks = listTasks(projectId);
      const t = getTask(tasks[0].id);
      assert.ok(t);
      assert.equal(t.title, "Task A");
    });

    it("lists tasks by project", () => {
      const tasks = listTasks(projectId);
      assert.equal(tasks.length, 3);
    });

    it("lists tasks filtered by status", () => {
      const tasks = listTasks(projectId, "in_definition");
      assert.equal(tasks.length, 3);
      const ready = listTasks(projectId, "ready_to_roll");
      assert.equal(ready.length, 0);
    });

    it("updates a task", () => {
      const tasks = listTasks(projectId);
      const updated = updateTask(tasks[0].id, { status: "ready_to_roll" });
      assert.ok(updated);
      assert.equal(updated.status, "ready_to_roll");
    });

    it("reorders tasks correctly", () => {
      const tasks = listTasks(projectId);
      // Move last task (sort_order=2) to position 0
      const lastTask = tasks.find((t) => t.sort_order === 2)!;
      reorderTask(lastTask.id, 0);

      const reordered = listTasks(projectId);
      const moved = reordered.find((t) => t.id === lastTask.id)!;
      assert.equal(moved.sort_order, 0);
      // Others should have shifted
      const others = reordered.filter((t) => t.id !== lastTask.id).sort((a, b) => a.sort_order - b.sort_order);
      assert.ok(others[0].sort_order >= 1);
    });

    it("returns undefined for missing task", () => {
      assert.equal(getTask("nonexistent"), undefined);
    });
  });

  describe("missions", () => {
    it("creates missions with title, priority, and status", () => {
      const mission = createMission({ title: "Launch Alpha", priority: "critical", status: "active" });
      assert.ok(mission.id);
      assert.equal(mission.title, "Launch Alpha");
      assert.equal(mission.priority, "critical");
      assert.equal(mission.status, "active");
    });

    it("edits mission fields and persists updates", () => {
      const mission = createMission({ title: "Patch Navigation", priority: "high", status: "planned" });
      const updated = updateMission(mission.id, { status: "blocked", priority: "medium", title: "Patch Nav v2" });
      assert.ok(updated);
      assert.equal(updated.status, "blocked");
      assert.equal(updated.priority, "medium");
      assert.equal(updated.title, "Patch Nav v2");

      const reloaded = getMission(mission.id);
      assert.ok(reloaded);
      assert.equal(reloaded.status, "blocked");
      assert.equal(reloaded.priority, "medium");
      assert.equal(reloaded.title, "Patch Nav v2");
    });

    it("lists missions with deterministic ordering and status filtering", () => {
      const low = createMission({ title: "Calibrate Sensors", priority: "low", status: "planned" });
      const high = createMission({ title: "Refuel", priority: "high", status: "planned" });
      const critical = createMission({ title: "Emergency Hull Check", priority: "critical", status: "blocked" });

      const all = listMissions();
      const criticalIdx = all.findIndex((m) => m.id === critical.id);
      const highIdx = all.findIndex((m) => m.id === high.id);
      const lowIdx = all.findIndex((m) => m.id === low.id);

      assert.ok(criticalIdx >= 0);
      assert.ok(highIdx >= 0);
      assert.ok(lowIdx >= 0);
      assert.ok(criticalIdx < highIdx);
      assert.ok(highIdx < lowIdx);

      const plannedOnly = listMissions("planned");
      assert.ok(plannedOnly.every((m) => m.status === "planned"));
      assert.ok(plannedOnly.some((m) => m.id === high.id));
      assert.equal(plannedOnly.some((m) => m.id === critical.id), false);
    });

    it("enforces mission constraints through DAL validation", () => {
      assert.throws(() => createMission({ title: "   " }), /Mission title is required/);
      assert.throws(() => createMission({ title: "Bad Priority", priority: "urgent" as never }), /Invalid mission priority: urgent/);
      assert.throws(() => createMission({ title: "Bad Status", status: "launching" as never }), /Invalid mission status: launching/);
    });
  });

  describe("run mission", () => {
    it("creates mission run records and advances mission status", () => {
      const mission = createMission({ title: "Run Alpha", priority: "high", status: "planned" });
      const run = runMission(mission.id);

      assert.ok(run.id);
      assert.equal(run.mission_id, mission.id);
      assert.equal(run.from_status, "planned");
      assert.equal(run.to_status, "active");
      assert.ok(run.triggered_at);

      const updatedMission = getMission(mission.id);
      assert.ok(updatedMission);
      assert.equal(updatedMission.status, "active");
    });

    it("applies transition rules across subsequent mission runs", () => {
      const mission = createMission({ title: "Run Beta", priority: "medium", status: "blocked" });

      const first = runMission(mission.id);
      assert.equal(first.from_status, "blocked");
      assert.equal(first.to_status, "active");

      const second = runMission(mission.id);
      assert.equal(second.from_status, "active");
      assert.equal(second.to_status, "completed");

      const completedMission = getMission(mission.id);
      assert.ok(completedMission);
      assert.equal(completedMission.status, "completed");
    });

    it("returns mission run history in deterministic reverse chronological order", async () => {
      const mission = createMission({ title: "Run History", priority: "high", status: "planned" });
      const first = runMission(mission.id);
      await new Promise((resolve) => setTimeout(resolve, 1100));
      const second = runMission(mission.id);

      const runs = listMissionRuns(mission.id);
      assert.equal(runs[0].id, second.id);
      assert.equal(runs[1].id, first.id);
    });

    it("returns an error for nonexistent mission IDs", () => {
      assert.throws(() => runMission("missing-mission-id"), /Mission not found: missing-mission-id/);
      assert.throws(() => listMissionRuns("missing-mission-id"), /Mission not found: missing-mission-id/);
    });
  });

  describe("captain logs", () => {
    it("adds captain log entries with text and timestamp", () => {
      const mission = createMission({ title: "Logbook Mission", priority: "medium", status: "active" });
      const log = createCaptainLog({ mission_id: mission.id, entry: "T+00:03 systems nominal" });

      assert.ok(log.id);
      assert.equal(log.mission_id, mission.id);
      assert.equal(log.entry, "T+00:03 systems nominal");
      assert.ok(log.created_at);
    });

    it("retrieves captain log history in reverse chronological order", async () => {
      const mission = createMission({ title: "Ordering Mission", priority: "low", status: "planned" });
      const older = createCaptainLog({ mission_id: mission.id, entry: "older entry" });
      await new Promise((resolve) => setTimeout(resolve, 1100));
      const newer = createCaptainLog({ mission_id: mission.id, entry: "newer entry" });

      const missionLogs = listCaptainLogs(mission.id);
      assert.ok(missionLogs.length >= 2);
      assert.equal(missionLogs[0].id, newer.id);
      assert.equal(missionLogs[1].id, older.id);
    });

    it("persists and queries captain log data", () => {
      const log = createCaptainLog({ entry: "General ship log" });
      const loaded = getCaptainLog(log.id);

      assert.ok(loaded);
      assert.equal(loaded.entry, "General ship log");
      assert.equal(loaded.mission_id, null);

      const allLogs = listCaptainLogs();
      assert.ok(allLogs.some((entry) => entry.id === log.id));
    });

    it("enforces captain log entry and mission references", () => {
      assert.throws(() => createCaptainLog({ entry: "   " }), /Captain log entry is required/);
      assert.throws(() => createCaptainLog({ mission_id: "missing-mission", entry: "hello" }), /Mission not found: missing-mission/);
    });
  });

  describe("checklist items", () => {
    it("creates checklist items with stable incremental ordering", () => {
      const mission = createMission({ title: "Checklist Mission", priority: "high", status: "planned" });
      const item1 = createChecklistItem({ mission_id: mission.id, label: "Fuel valves armed" });
      const item2 = createChecklistItem({ mission_id: mission.id, label: "Telemetry uplink green" });

      assert.equal(item1.sort_order, 0);
      assert.equal(item2.sort_order, 1);
      assert.equal(item1.is_complete, 0);
      assert.equal(item2.is_complete, 0);
    });

    it("toggles checklist item completion state and persists it", () => {
      const mission = createMission({ title: "Toggle Mission", priority: "medium", status: "active" });
      const item = createChecklistItem({ mission_id: mission.id, label: "Ignition sequence armed" });

      const completed = toggleChecklistItem(item.id, true);
      assert.ok(completed);
      assert.equal(completed.is_complete, 1);

      const reopened = toggleChecklistItem(item.id, false);
      assert.ok(reopened);
      assert.equal(reopened.is_complete, 0);

      const loaded = getChecklistItem(item.id);
      assert.ok(loaded);
      assert.equal(loaded.is_complete, 0);
    });

    it("lists checklist items in stable display order", () => {
      const mission = createMission({ title: "Ordering Checklist Mission", priority: "low", status: "planned" });
      const late = createChecklistItem({ mission_id: mission.id, label: "Late by sort", sort_order: 2 });
      const early = createChecklistItem({ mission_id: mission.id, label: "Early by sort", sort_order: 0 });
      const middle = createChecklistItem({ mission_id: mission.id, label: "Middle by sort", sort_order: 1 });

      const listed = listChecklistItems(mission.id);
      assert.deepEqual(
        listed.map((item) => item.id),
        [early.id, middle.id, late.id],
      );
    });

    it("enforces checklist constraints via DAL", () => {
      const mission = createMission({ title: "Checklist Constraints", priority: "medium", status: "planned" });
      assert.throws(() => createChecklistItem({ mission_id: mission.id, label: "   " }), /Checklist label is required/);
      assert.throws(() => createChecklistItem({ mission_id: "missing-mission", label: "Ready" }), /Mission not found: missing-mission/);
      assert.throws(() => createChecklistItem({ mission_id: mission.id, label: "Bad sort", sort_order: -1 }), /Checklist sort_order must be a non-negative integer/);
    });
  });
});
