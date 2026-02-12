import Database from "better-sqlite3";
import { v4 as uuidv4 } from "uuid";
import { applySchema } from "./schema.js";

export interface Project {
  id: string;
  name: string;
  description: string | null;
  repo_url: string | null;
  tech_stack: string | null;
  conventions: string | null;
  goals: string | null;
  vision: string | null;
  mission: string | null;
  created_at: string;
  updated_at: string;
}

export interface Task {
  id: string;
  project_id: string;
  title: string;
  description: string | null;
  type: "feature" | "bugfix" | "security-audit";
  status: "in_definition" | "ready_to_roll";
  sort_order: number;
  antfarm_run_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface Mission {
  id: string;
  title: string;
  description: string | null;
  priority: "low" | "medium" | "high" | "critical";
  status: "planned" | "active" | "blocked" | "completed" | "aborted";
  created_at: string;
  updated_at: string;
}

export interface CaptainLog {
  id: string;
  mission_id: string | null;
  entry: string;
  created_at: string;
  updated_at: string;
}

export interface ChecklistItem {
  id: string;
  mission_id: string;
  label: string;
  is_complete: 0 | 1;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export interface MissionRun {
  id: string;
  mission_id: string;
  from_status: Mission["status"];
  to_status: Mission["status"];
  triggered_at: string;
  created_at: string;
  updated_at: string;
}

const MISSION_PRIORITIES = ["low", "medium", "high", "critical"] as const;
const MISSION_STATUSES = ["planned", "active", "blocked", "completed", "aborted"] as const;

let db: Database.Database;

function ensureNonEmptyString(value: string, fieldName: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`${fieldName} is required`);
  }
  return trimmed;
}

function ensureMissionExists(id: string): void {
  if (!getMission(id)) {
    throw new Error(`Mission not found: ${id}`);
  }
}

function ensureMissionPriority(value: string): Mission["priority"] {
  if (!MISSION_PRIORITIES.includes(value as Mission["priority"])) {
    throw new Error(`Invalid mission priority: ${value}`);
  }
  return value as Mission["priority"];
}

function ensureMissionStatus(value: string): Mission["status"] {
  if (!MISSION_STATUSES.includes(value as Mission["status"])) {
    throw new Error(`Invalid mission status: ${value}`);
  }
  return value as Mission["status"];
}

export function initDb(path = ":memory:"): Database.Database {
  db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  applySchema(db);
  return db;
}

export function getDb(): Database.Database {
  if (!db) throw new Error("Database not initialized. Call initDb() first.");
  return db;
}

// ── Projects ──

export function createProject(data: Partial<Omit<Project, "id" | "created_at" | "updated_at">> & { name: string }): Project {
  const id = uuidv4();
  const d = getDb();
  d.prepare(`
    INSERT INTO projects (id, name, description, repo_url, tech_stack, conventions, goals, vision, mission)
    VALUES (@id, @name, @description, @repo_url, @tech_stack, @conventions, @goals, @vision, @mission)
  `).run({
    id,
    name: data.name,
    description: data.description ?? null,
    repo_url: data.repo_url ?? null,
    tech_stack: data.tech_stack ?? null,
    conventions: data.conventions ?? null,
    goals: data.goals ?? null,
    vision: data.vision ?? null,
    mission: data.mission ?? null,
  });
  return getProject(id)!;
}

export function getProject(id: string): Project | undefined {
  return getDb().prepare("SELECT * FROM projects WHERE id = ?").get(id) as Project | undefined;
}

export function listProjects(): Project[] {
  return getDb().prepare("SELECT * FROM projects ORDER BY created_at DESC").all() as Project[];
}

export function updateProject(id: string, data: Partial<Omit<Project, "id" | "created_at" | "updated_at">>): Project | undefined {
  const d = getDb();
  const existing = getProject(id);
  if (!existing) return undefined;

  const fields = Object.keys(data).filter((k) => data[k as keyof typeof data] !== undefined);
  if (fields.length === 0) return existing;

  const sets = fields.map((f) => `${f} = @${f}`).join(", ");
  d.prepare(`UPDATE projects SET ${sets}, updated_at = datetime('now') WHERE id = @id`).run({ ...data, id });
  return getProject(id);
}

// ── Tasks ──

export function createTask(data: Partial<Omit<Task, "id" | "created_at" | "updated_at">> & { project_id: string; title: string; type: Task["type"] }): Task {
  const id = uuidv4();
  const d = getDb();

  // Default sort_order to max+1 for the project
  let sortOrder = data.sort_order;
  if (sortOrder === undefined) {
    const row = d.prepare("SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM tasks WHERE project_id = ?").get(data.project_id) as { next: number };
    sortOrder = row.next;
  }

  d.prepare(`
    INSERT INTO tasks (id, project_id, title, description, type, status, sort_order, antfarm_run_id)
    VALUES (@id, @project_id, @title, @description, @type, @status, @sort_order, @antfarm_run_id)
  `).run({
    id,
    project_id: data.project_id,
    title: data.title,
    description: data.description ?? null,
    type: data.type,
    status: data.status ?? "in_definition",
    sort_order: sortOrder,
    antfarm_run_id: data.antfarm_run_id ?? null,
  });
  return getTask(id)!;
}

export function getTask(id: string): Task | undefined {
  return getDb().prepare("SELECT * FROM tasks WHERE id = ?").get(id) as Task | undefined;
}

export function listTasks(projectId: string, status?: Task["status"]): Task[] {
  const d = getDb();
  if (status) {
    return d.prepare("SELECT * FROM tasks WHERE project_id = ? AND status = ? ORDER BY sort_order ASC, created_at ASC, id ASC").all(projectId, status) as Task[];
  }
  return d.prepare("SELECT * FROM tasks WHERE project_id = ? ORDER BY sort_order ASC, created_at ASC, id ASC").all(projectId) as Task[];
}

export function updateTask(id: string, data: Partial<Omit<Task, "id" | "created_at" | "updated_at">>): Task | undefined {
  const d = getDb();
  const existing = getTask(id);
  if (!existing) return undefined;

  const fields = Object.keys(data).filter((k) => data[k as keyof typeof data] !== undefined);
  if (fields.length === 0) return existing;

  const sets = fields.map((f) => `${f} = @${f}`).join(", ");
  d.prepare(`UPDATE tasks SET ${sets}, updated_at = datetime('now') WHERE id = @id`).run({ ...data, id });
  return getTask(id);
}

export function reorderTask(id: string, newPosition: number): Task | undefined {
  const d = getDb();
  const task = getTask(id);
  if (!task) return undefined;

  const oldPosition = task.sort_order;
  if (oldPosition === newPosition) return task;

  const txn = d.transaction(() => {
    if (newPosition < oldPosition) {
      // Moving up: shift items in [newPosition, oldPosition) down by 1
      d.prepare(`
        UPDATE tasks SET sort_order = sort_order + 1, updated_at = datetime('now')
        WHERE project_id = ? AND sort_order >= ? AND sort_order < ? AND id != ?
      `).run(task.project_id, newPosition, oldPosition, id);
    } else {
      // Moving down: shift items in (oldPosition, newPosition] up by 1
      d.prepare(`
        UPDATE tasks SET sort_order = sort_order - 1, updated_at = datetime('now')
        WHERE project_id = ? AND sort_order > ? AND sort_order <= ? AND id != ?
      `).run(task.project_id, oldPosition, newPosition, id);
    }
    d.prepare(`UPDATE tasks SET sort_order = ?, updated_at = datetime('now') WHERE id = ?`).run(newPosition, id);
  });
  txn();

  return getTask(id);
}

// ── Missions ──

export function createMission(data: Partial<Omit<Mission, "id" | "created_at" | "updated_at">> & { title: string }): Mission {
  const id = uuidv4();
  const d = getDb();
  const title = ensureNonEmptyString(data.title, "Mission title");
  const priority = ensureMissionPriority(data.priority ?? "medium");
  const status = ensureMissionStatus(data.status ?? "planned");

  d.prepare(`
    INSERT INTO missions (id, title, description, priority, status)
    VALUES (@id, @title, @description, @priority, @status)
  `).run({
    id,
    title,
    description: data.description ?? null,
    priority,
    status,
  });
  return getMission(id)!;
}

export function getMission(id: string): Mission | undefined {
  return getDb().prepare("SELECT * FROM missions WHERE id = ?").get(id) as Mission | undefined;
}

export function listMissions(status?: Mission["status"]): Mission[] {
  const d = getDb();
  const sql = `
    SELECT * FROM missions
    ${status ? "WHERE status = ?" : ""}
    ORDER BY
      CASE priority
        WHEN 'critical' THEN 0
        WHEN 'high' THEN 1
        WHEN 'medium' THEN 2
        WHEN 'low' THEN 3
      END,
      created_at DESC,
      id ASC
  `;

  if (status) {
    return d.prepare(sql).all(status) as Mission[];
  }
  return d.prepare(sql).all() as Mission[];
}

export function updateMission(id: string, data: Partial<Omit<Mission, "id" | "created_at" | "updated_at">>): Mission | undefined {
  const d = getDb();
  const existing = getMission(id);
  if (!existing) return undefined;

  if (data.title !== undefined) {
    data.title = ensureNonEmptyString(data.title, "Mission title");
  }
  if (data.priority !== undefined) {
    data.priority = ensureMissionPriority(data.priority);
  }
  if (data.status !== undefined) {
    data.status = ensureMissionStatus(data.status);
  }

  const fields = Object.keys(data).filter((k) => data[k as keyof typeof data] !== undefined);
  if (fields.length === 0) return existing;

  const sets = fields.map((f) => `${f} = @${f}`).join(", ");
  d.prepare(`UPDATE missions SET ${sets}, updated_at = datetime('now') WHERE id = @id`).run({ ...data, id });
  return getMission(id);
}

const MISSION_STATUS_TRANSITIONS: Record<Mission["status"], Mission["status"]> = {
  planned: "active",
  active: "completed",
  blocked: "active",
  completed: "completed",
  aborted: "aborted",
};

export function runMission(missionId: string): MissionRun {
  const d = getDb();

  const txn = d.transaction((id: string): MissionRun => {
    const mission = getMission(id);
    if (!mission) {
      throw new Error(`Mission not found: ${id}`);
    }

    const fromStatus = mission.status;
    const toStatus = MISSION_STATUS_TRANSITIONS[fromStatus];
    const runId = uuidv4();

    d.prepare(`
      INSERT INTO mission_runs (id, mission_id, from_status, to_status, triggered_at)
      VALUES (@id, @mission_id, @from_status, @to_status, datetime('now'))
    `).run({
      id: runId,
      mission_id: id,
      from_status: fromStatus,
      to_status: toStatus,
    });

    d.prepare(`UPDATE missions SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(toStatus, id);

    return d.prepare("SELECT * FROM mission_runs WHERE id = ?").get(runId) as MissionRun;
  });

  return txn(missionId);
}

export function listMissionRuns(missionId: string): MissionRun[] {
  ensureMissionExists(missionId);
  return getDb()
    .prepare("SELECT * FROM mission_runs WHERE mission_id = ? ORDER BY triggered_at DESC, id DESC")
    .all(missionId) as MissionRun[];
}

// ── Captain Logs ──

export function createCaptainLog(data: { entry: string; mission_id?: string | null }): CaptainLog {
  const id = uuidv4();
  const d = getDb();
  const entry = ensureNonEmptyString(data.entry, "Captain log entry");
  if (data.mission_id) {
    ensureMissionExists(data.mission_id);
  }

  d.prepare(`
    INSERT INTO captain_logs (id, mission_id, entry)
    VALUES (@id, @mission_id, @entry)
  `).run({
    id,
    mission_id: data.mission_id ?? null,
    entry,
  });

  return getCaptainLog(id)!;
}

export function getCaptainLog(id: string): CaptainLog | undefined {
  return getDb().prepare("SELECT * FROM captain_logs WHERE id = ?").get(id) as CaptainLog | undefined;
}

export function listCaptainLogs(missionId?: string): CaptainLog[] {
  const d = getDb();
  const orderBy = "ORDER BY created_at DESC, id DESC";

  if (missionId) {
    return d.prepare(`SELECT * FROM captain_logs WHERE mission_id = ? ${orderBy}`).all(missionId) as CaptainLog[];
  }

  return d.prepare(`SELECT * FROM captain_logs ${orderBy}`).all() as CaptainLog[];
}

// ── Checklist Items ──

export function createChecklistItem(data: { mission_id: string; label: string; sort_order?: number }): ChecklistItem {
  const id = uuidv4();
  const d = getDb();
  ensureMissionExists(data.mission_id);
  const label = ensureNonEmptyString(data.label, "Checklist label");

  let sortOrder = data.sort_order;
  if (sortOrder === undefined) {
    const row = d.prepare("SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM checklist_items WHERE mission_id = ?").get(data.mission_id) as { next: number };
    sortOrder = row.next;
  } else if (!Number.isInteger(sortOrder) || sortOrder < 0) {
    throw new Error("Checklist sort_order must be a non-negative integer");
  }

  d.prepare(`
    INSERT INTO checklist_items (id, mission_id, label, sort_order)
    VALUES (@id, @mission_id, @label, @sort_order)
  `).run({
    id,
    mission_id: data.mission_id,
    label,
    sort_order: sortOrder,
  });

  return getChecklistItem(id)!;
}

export function getChecklistItem(id: string): ChecklistItem | undefined {
  return getDb().prepare("SELECT * FROM checklist_items WHERE id = ?").get(id) as ChecklistItem | undefined;
}

export function listChecklistItems(missionId: string): ChecklistItem[] {
  return getDb()
    .prepare("SELECT * FROM checklist_items WHERE mission_id = ? ORDER BY sort_order ASC, created_at ASC, id ASC")
    .all(missionId) as ChecklistItem[];
}

export function toggleChecklistItem(id: string, isComplete: boolean): ChecklistItem | undefined {
  const d = getDb();
  const existing = getChecklistItem(id);
  if (!existing) return undefined;

  d.prepare(`UPDATE checklist_items SET is_complete = ?, updated_at = datetime('now') WHERE id = ?`).run(isComplete ? 1 : 0, id);
  return getChecklistItem(id);
}
