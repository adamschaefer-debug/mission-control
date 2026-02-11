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

  it("has foreign key from tasks.project_id to projects.id", () => {
    const fks = db.prepare("PRAGMA foreign_key_list(tasks)").all() as FKInfo[];
    const fk = fks.find((f) => f.from === "project_id");
    assert.ok(fk, "missing FK on project_id");
    assert.equal(fk.table, "projects");
    assert.equal(fk.to, "id");
  });

  it("is idempotent (can apply twice)", () => {
    assert.doesNotThrow(() => applySchema(db));
  });
});
