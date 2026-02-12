import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import path from "node:path";
import {
  createCaptainLog,
  createChecklistItem,
  createMission,
  getMission,
  listCaptainLogs,
  listChecklistItems,
  listMissions,
  runMission,
  toggleChecklistItem,
  updateMission,
  type Mission,
} from "./db/index.js";

interface ApiError {
  error: string;
}

interface ApiServerOptions {
  staticDir?: string;
  shellFile?: string;
}

class ApiHttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiHttpError";
  }
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function sendError(res: ServerResponse, statusCode: number, message: string): void {
  sendJson(res, statusCode, { error: message } satisfies ApiError);
}

function sendText(res: ServerResponse, statusCode: number, message: string): void {
  res.statusCode = statusCode;
  res.setHeader("content-type", "text/plain; charset=utf-8");
  res.end(message);
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }

  if (chunks.length === 0) {
    return {};
  }

  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) {
    return {};
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Body must be a JSON object");
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid JSON body";
    throw new Error(`Invalid JSON body: ${message}`);
  }
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function normalizeRepositoryError(error: Error): ApiHttpError {
  if (error.message.startsWith("Mission not found:")) {
    return new ApiHttpError(404, "mission not found");
  }
  return new ApiHttpError(400, error.message || "Bad request");
}

function isMissionPriority(value: unknown): value is Mission["priority"] {
  return value === "low" || value === "medium" || value === "high" || value === "critical";
}

function isMissionStatus(value: unknown): value is Mission["status"] {
  return value === "planned" || value === "active" || value === "blocked" || value === "completed" || value === "aborted";
}

function contentTypeFor(filePath: string): string {
  const extension = path.extname(filePath).toLowerCase();
  switch (extension) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".js":
      return "text/javascript; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".json":
      return "application/json; charset=utf-8";
    case ".svg":
      return "image/svg+xml";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    default:
      return "application/octet-stream";
  }
}

function safeResolveStaticPath(staticDir: string, requestPath: string): string | null {
  const normalizedPath = decodeURIComponent(requestPath).replace(/^\/+/, "");
  const resolved = path.resolve(staticDir, normalizedPath);
  const relativeToStatic = path.relative(staticDir, resolved);
  if (relativeToStatic.startsWith("..") || path.isAbsolute(relativeToStatic)) {
    return null;
  }
  return resolved;
}

function sendStaticFile(res: ServerResponse, filePath: string): void {
  res.statusCode = 200;
  res.setHeader("content-type", contentTypeFor(filePath));
  createReadStream(filePath).pipe(res);
}

function serveSpaRequest(req: IncomingMessage, res: ServerResponse, staticDir: string, shellFile: string): void {
  const method = req.method ?? "GET";
  if (method !== "GET" && method !== "HEAD") {
    sendText(res, 404, "route not found");
    return;
  }

  const url = new URL(req.url ?? "/", "http://localhost");
  const requestPath = url.pathname;

  const requestedFile = safeResolveStaticPath(staticDir, requestPath);
  if (!requestedFile) {
    sendText(res, 400, "invalid asset path");
    return;
  }

  if (existsSync(requestedFile) && statSync(requestedFile).isFile()) {
    return sendStaticFile(res, requestedFile);
  }

  const shellPath = path.resolve(staticDir, shellFile);
  if (!existsSync(shellPath) || !statSync(shellPath).isFile()) {
    sendText(res, 404, "app shell not found");
    return;
  }

  return sendStaticFile(res, shellPath);
}

export async function handleApiRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const method = req.method ?? "GET";
  const url = new URL(req.url ?? "/", "http://localhost");
  const path = url.pathname;

  try {
    if (method === "GET" && path === "/api/missions") {
      const statusParam = url.searchParams.get("status");
      if (statusParam && !isMissionStatus(statusParam)) {
        return sendError(res, 400, "Invalid status filter");
      }
      const status: Mission["status"] | undefined = statusParam && isMissionStatus(statusParam) ? statusParam : undefined;
      return sendJson(res, 200, { missions: listMissions(status) });
    }

    if (method === "POST" && path === "/api/missions") {
      const body = await readJsonBody(req);
      const title = asString(body.title)?.trim();
      if (!title) {
        return sendError(res, 400, "title is required");
      }

      const descriptionRaw = body.description;
      if (descriptionRaw !== undefined && descriptionRaw !== null && typeof descriptionRaw !== "string") {
        return sendError(res, 400, "description must be a string or null");
      }

      const priorityRaw = body.priority;
      if (priorityRaw !== undefined && !isMissionPriority(priorityRaw)) {
        return sendError(res, 400, "priority must be one of: low, medium, high, critical");
      }

      const statusRaw = body.status;
      if (statusRaw !== undefined && !isMissionStatus(statusRaw)) {
        return sendError(res, 400, "status must be one of: planned, active, blocked, completed, aborted");
      }

      const mission = createMission({
        title,
        description: descriptionRaw as string | null | undefined,
        priority: priorityRaw,
        status: statusRaw,
      });

      return sendJson(res, 201, { mission });
    }

    if (method === "PATCH" && /^\/api\/missions\/[^/]+$/.test(path)) {
      const missionId = decodeURIComponent(path.split("/")[3]);
      const body = await readJsonBody(req);

      const patch: Partial<Pick<Mission, "title" | "description" | "priority" | "status">> = {};

      if (body.title !== undefined) {
        const title = asString(body.title)?.trim();
        if (!title) {
          return sendError(res, 400, "title must be a non-empty string when provided");
        }
        patch.title = title;
      }

      if (body.description !== undefined) {
        if (body.description !== null && typeof body.description !== "string") {
          return sendError(res, 400, "description must be a string or null");
        }
        patch.description = body.description as string | null;
      }

      if (body.priority !== undefined) {
        if (!isMissionPriority(body.priority)) {
          return sendError(res, 400, "priority must be one of: low, medium, high, critical");
        }
        patch.priority = body.priority;
      }

      if (body.status !== undefined) {
        if (!isMissionStatus(body.status)) {
          return sendError(res, 400, "status must be one of: planned, active, blocked, completed, aborted");
        }
        patch.status = body.status;
      }

      if (Object.keys(patch).length === 0) {
        return sendError(res, 400, "At least one updatable field is required");
      }

      const mission = updateMission(missionId, patch);
      if (!mission) {
        return sendError(res, 404, "mission not found");
      }

      return sendJson(res, 200, { mission });
    }

    if (method === "POST" && /^\/api\/missions\/[^/]+\/run$/.test(path)) {
      const missionId = decodeURIComponent(path.split("/")[3]);
      if (!getMission(missionId)) {
        return sendError(res, 404, "mission not found");
      }

      const run = runMission(missionId);
      const mission = getMission(missionId)!;
      return sendJson(res, 200, { mission, run });
    }

    if (method === "GET" && path === "/api/logs") {
      const missionId = url.searchParams.get("missionId") ?? undefined;
      return sendJson(res, 200, { logs: listCaptainLogs(missionId) });
    }

    if (method === "POST" && path === "/api/logs") {
      const body = await readJsonBody(req);
      const entry = asString(body.entry)?.trim();
      if (!entry) {
        return sendError(res, 400, "entry is required");
      }

      const missionId = body.mission_id;
      if (missionId !== undefined && missionId !== null && typeof missionId !== "string") {
        return sendError(res, 400, "mission_id must be a string or null");
      }

      const log = createCaptainLog({ entry, mission_id: missionId as string | null | undefined });
      return sendJson(res, 201, { log });
    }

    if (method === "GET" && path === "/api/checklist") {
      const missionId = url.searchParams.get("missionId");
      if (!missionId) {
        return sendError(res, 400, "missionId query param is required");
      }
      return sendJson(res, 200, { items: listChecklistItems(missionId) });
    }

    if (method === "POST" && path === "/api/checklist") {
      const body = await readJsonBody(req);
      const missionId = asString(body.mission_id)?.trim();
      if (!missionId) {
        return sendError(res, 400, "mission_id is required");
      }

      const label = asString(body.label)?.trim();
      if (!label) {
        return sendError(res, 400, "label is required");
      }

      let sortOrder: number | undefined;
      if (body.sort_order !== undefined) {
        const rawSortOrder = body.sort_order;
        if (typeof rawSortOrder !== "number" || !Number.isInteger(rawSortOrder) || rawSortOrder < 0) {
          return sendError(res, 400, "sort_order must be a non-negative integer");
        }
        sortOrder = rawSortOrder;
      }

      const item = createChecklistItem({
        mission_id: missionId,
        label,
        sort_order: sortOrder,
      });

      return sendJson(res, 201, { item });
    }

    if (method === "PATCH" && /^\/api\/checklist\/[^/]+\/toggle$/.test(path)) {
      const itemId = decodeURIComponent(path.split("/")[3]);
      const body = await readJsonBody(req);
      if (typeof body.is_complete !== "boolean") {
        return sendError(res, 400, "is_complete must be a boolean");
      }

      const item = toggleChecklistItem(itemId, body.is_complete);
      if (!item) {
        return sendError(res, 404, "checklist item not found");
      }

      return sendJson(res, 200, { item });
    }

    return sendError(res, 404, "route not found");
  } catch (error) {
    if (error instanceof ApiHttpError) {
      return sendError(res, error.statusCode, error.message);
    }
    if (error instanceof Error) {
      const normalized = normalizeRepositoryError(error);
      return sendError(res, normalized.statusCode, normalized.message);
    }
    return sendError(res, 400, "Bad request");
  }
}

export function createApiServer(options: ApiServerOptions = {}) {
  const staticDir = options.staticDir ?? path.resolve(process.cwd(), "public");
  const shellFile = options.shellFile ?? "index.html";

  return createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      void handleApiRequest(req, res);
      return;
    }

    serveSpaRequest(req, res, staticDir, shellFile);
  });
}
