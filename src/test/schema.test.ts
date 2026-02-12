import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { applySchema } from "../db/schema.js";

interface ColumnInfo {
  name: string;
  type: string;
  notnull: number;
  pk: number;
}

interface FKInfo {
  table: string;
  from: string;
  to: string;
}

describe("schema", () => {
  let db: Database.Database;

  before(() => {
    db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    applySchema(db);
  });

  after(() => {
    db.close();
  });

  it("creates the projects table with all columns", () => {
    const cols = db.prepare("PRAGMA table_info(projects)").all() as ColumnInfo[];
    const names = cols.map((c) => c.name);
    const expected = [
      "id", "name", "description", "repo_url", "tech_stack",
      "conventions", "goals", "vision", "mission", "created_at", "updated_at",
    ];
    for (const col of expected) {
      assert.ok(names.includes(col), `projects missing column: ${col}`);
    }
    const pk = cols.find((c) => c.pk === 1);
    assert.ok(pk);
    assert.equal(pk.name, "id");
  });

  it("creates the tasks table with all columns", () => {
    const cols = db.prepare("PRAGMA table_info(tasks)").all() as ColumnInfo[];
    const names = cols.map((c) => c.name);
    const expected = [
      "id", "project_id", "title", "description", "type",
      "status", "sort_order", "antfarm_run_id", "created_at", "updated_at",
    ];
    for (const col of expected) {
      assert.ok(names.includes(col), `tasks missing column: ${col}`);
    }
    const pk = cols.find((c) => c.pk === 1);
    assert.ok(pk);
    assert.equal(pk.name, "id");
  });

  it("creates mission control tables with expected columns", () => {
    const missions = db.prepare("PRAGMA table_info(missions)").all() as ColumnInfo[];
    const missionCols = missions.map((c) => c.name);
    for (const col of ["id", "title", "description", "priority", "status", "created_at", "updated_at"]) {
      assert.ok(missionCols.includes(col), `missions missing column: ${col}`);
    }

    const logs = db.prepare("PRAGMA table_info(captain_logs)").all() as ColumnInfo[];
    const logCols = logs.map((c) => c.name);
    for (const col of ["id", "mission_id", "entry", "created_at", "updated_at"]) {
      assert.ok(logCols.includes(col), `captain_logs missing column: ${col}`);
    }

    const checklist = db.prepare("PRAGMA table_info(checklist_items)").all() as ColumnInfo[];
    const checklistCols = checklist.map((c) => c.name);
    for (const col of ["id", "mission_id", "label", "is_complete", "sort_order", "created_at", "updated_at"]) {
      assert.ok(checklistCols.includes(col), `checklist_items missing column: ${col}`);
    }

    const runs = db.prepare("PRAGMA table_info(mission_runs)").all() as ColumnInfo[];
    const runCols = runs.map((c) => c.name);
    for (const col of ["id", "mission_id", "from_status", "to_status", "triggered_at", "created_at", "updated_at"]) {
      assert.ok(runCols.includes(col), `mission_runs missing column: ${col}`);
    }
  });

  it("has foreign key from tasks.project_id to projects.id", () => {
    const fks = db.prepare("PRAGMA foreign_key_list(tasks)").all() as FKInfo[];
    const fk = fks.find((f) => f.from === "project_id");
    assert.ok(fk, "missing FK on project_id");
    assert.equal(fk.table, "projects");
    assert.equal(fk.to, "id");
  });

  it("has foreign keys for mission relationships", () => {
    const logFks = db.prepare("PRAGMA foreign_key_list(captain_logs)").all() as FKInfo[];
    const logFk = logFks.find((f) => f.from === "mission_id");
    assert.ok(logFk, "missing FK on captain_logs.mission_id");
    assert.equal(logFk.table, "missions");
    assert.equal(logFk.to, "id");

    const checklistFks = db.prepare("PRAGMA foreign_key_list(checklist_items)").all() as FKInfo[];
    const checklistFk = checklistFks.find((f) => f.from === "mission_id");
    assert.ok(checklistFk, "missing FK on checklist_items.mission_id");
    assert.equal(checklistFk.table, "missions");
    assert.equal(checklistFk.to, "id");

    const runFks = db.prepare("PRAGMA foreign_key_list(mission_runs)").all() as FKInfo[];
    const runFk = runFks.find((f) => f.from === "mission_id");
    assert.ok(runFk, "missing FK on mission_runs.mission_id");
    assert.equal(runFk.table, "missions");
    assert.equal(runFk.to, "id");
  });

  it("enforces mission status and priority CHECK constraints", () => {
    assert.doesNotThrow(() => {
      db.prepare("INSERT INTO missions (id, title, priority, status) VALUES (?, ?, ?, ?)").run("m-ok", "Mission", "high", "active");
    });

    assert.throws(() => {
      db.prepare("INSERT INTO missions (id, title, priority, status) VALUES (?, ?, ?, ?)").run("m-bad-priority", "Mission", "urgent", "active");
    });

    assert.throws(() => {
      db.prepare("INSERT INTO missions (id, title, priority, status) VALUES (?, ?, ?, ?)").run("m-bad-status", "Mission", "high", "launching");
    });
  });

  it("enforces relational integrity for mission-linked tables", () => {
    assert.throws(() => {
      db.prepare("INSERT INTO checklist_items (id, mission_id, label) VALUES (?, ?, ?)").run("ci-bad", "missing-mission", "Ready");
    });

    assert.throws(() => {
      db.prepare("INSERT INTO mission_runs (id, mission_id, from_status, to_status) VALUES (?, ?, ?, ?)").run("mr-bad", "missing-mission", "planned", "active");
    });
  });

  it("is idempotent (can apply twice)", () => {
    assert.doesNotThrow(() => applySchema(db));
  });
});
