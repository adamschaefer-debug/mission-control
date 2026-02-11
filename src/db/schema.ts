import Database from "better-sqlite3";

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  repo_url TEXT,
  tech_stack TEXT,
  conventions TEXT,
  goals TEXT,
  vision TEXT,
  mission TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id),
  title TEXT NOT NULL,
  description TEXT,
  type TEXT NOT NULL CHECK (type IN ('feature', 'bugfix', 'security-audit')),
  status TEXT NOT NULL DEFAULT 'in_definition' CHECK (status IN ('in_definition', 'ready_to_roll')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  antfarm_run_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON tasks(project_id);
`;

export function applySchema(db: Database.Database): void {
  db.exec(SCHEMA_SQL);
}
