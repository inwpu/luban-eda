import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Run, RunEvent, RunStatus, EventType } from "@luban/contracts";

export interface KnowledgeRecord {
  id: string;
  runId: string;
  caseId: string;
  op: string;
  target: string;
  before: string;
  after: string;
  net: string;
  verified: boolean;
  createdAt: string;
}

export interface KnowledgeFilter {
  op?: string;
  target?: string;
  caseId?: string;
  net?: string;
  limit?: number;
}

export interface ArtifactRecord {
  id: string;
  runId: string;
  name: string;
  path: string;
  sha256: string;
  createdAt: string;
}

export class Store {
  private db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        case_id TEXT NOT NULL,
        model TEXT NOT NULL,
        mode TEXT NOT NULL,
        status TEXT NOT NULL,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        result TEXT
      );
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        ts TEXT NOT NULL,
        type TEXT NOT NULL,
        payload TEXT NOT NULL,
        UNIQUE(run_id, seq)
      );
      CREATE INDEX IF NOT EXISTS idx_events_run_seq ON events(run_id, seq);
      CREATE TABLE IF NOT EXISTS artifacts (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        name TEXT NOT NULL,
        path TEXT NOT NULL,
        sha256 TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS approvals (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS knowledge (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        case_id TEXT NOT NULL,
        op TEXT NOT NULL,
        target TEXT NOT NULL,
        before TEXT NOT NULL DEFAULT '',
        after TEXT NOT NULL DEFAULT '',
        net TEXT NOT NULL DEFAULT '',
        verified INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        UNIQUE(run_id, op, target, before, after)
      );
      CREATE INDEX IF NOT EXISTS idx_knowledge_op_target ON knowledge(op, target);
      CREATE INDEX IF NOT EXISTS idx_knowledge_case ON knowledge(case_id);
    `);
  }

  createRun(run: Run): void {
    this.db
      .prepare(
        `INSERT INTO runs (id, case_id, model, mode, status, started_at, finished_at, result)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        run.id,
        run.caseId,
        run.model,
        run.mode,
        run.status,
        run.startedAt,
        run.finishedAt ?? null,
        run.result ?? null
      );
  }

  updateRun(
    id: string,
    patch: Partial<Pick<Run, "status" | "finishedAt" | "result" | "model">>
  ): void {
    const fields: string[] = [];
    const values: Array<string | number | null> = [];
    if (patch.status !== undefined) {
      fields.push("status = ?");
      values.push(patch.status);
    }
    if (patch.finishedAt !== undefined) {
      fields.push("finished_at = ?");
      values.push(patch.finishedAt);
    }
    if (patch.result !== undefined) {
      fields.push("result = ?");
      values.push(patch.result);
    }
    if (patch.model !== undefined) {
      fields.push("model = ?");
      values.push(patch.model);
    }
    if (fields.length === 0) return;
    values.push(id);
    this.db.prepare(`UPDATE runs SET ${fields.join(", ")} WHERE id = ?`).run(...values);
  }

  getRun(id: string): Run | undefined {
    const row = this.db.prepare(`SELECT * FROM runs WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? rowToRun(row) : undefined;
  }

  listRuns(limit = 50): Run[] {
    const rows = this.db
      .prepare(`SELECT * FROM runs ORDER BY started_at DESC LIMIT ?`)
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map(rowToRun);
  }

  nextSeq(runId: string): number {
    const row = this.db
      .prepare(`SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM events WHERE run_id = ?`)
      .get(runId) as { seq: number };
    return row.seq;
  }

  appendEvent(event: RunEvent): RunEvent {
    this.db
      .prepare(
        `INSERT INTO events (run_id, seq, ts, type, payload) VALUES (?, ?, ?, ?, ?)`
      )
      .run(event.runId, event.seq, event.ts, event.type, JSON.stringify(event.payload));
    return event;
  }

  getEvents(runId: string, afterSeq = -1, limit = 2000): RunEvent[] {
    const rows = this.db
      .prepare(
        `SELECT seq, ts, run_id, type, payload FROM events
         WHERE run_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?`
      )
      .all(runId, afterSeq, limit) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      seq: Number(row.seq),
      ts: String(row.ts),
      runId: String(row.run_id),
      type: String(row.type) as EventType,
      payload: JSON.parse(String(row.payload)) as Record<string, unknown>
    }));
  }

  addArtifact(artifact: ArtifactRecord): void {
    this.db
      .prepare(
        `INSERT INTO artifacts (id, run_id, name, path, sha256, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        artifact.id,
        artifact.runId,
        artifact.name,
        artifact.path,
        artifact.sha256,
        artifact.createdAt
      );
  }

  listArtifacts(runId: string): ArtifactRecord[] {
    const rows = this.db
      .prepare(`SELECT * FROM artifacts WHERE run_id = ? ORDER BY created_at ASC`)
      .all(runId) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      runId: String(row.run_id),
      name: String(row.name),
      path: String(row.path),
      sha256: String(row.sha256),
      createdAt: String(row.created_at)
    }));
  }

  recordApproval(runId: string, status: "approved" | "rejected"): void {
    this.db
      .prepare(`INSERT INTO approvals (id, run_id, status, created_at) VALUES (?, ?, ?, ?)`)
      .run(`${runId}-${Date.now()}`, runId, status, new Date().toISOString());
  }

  addKnowledge(record: KnowledgeRecord): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO knowledge (id, run_id, case_id, op, target, before, after, net, verified, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        record.id,
        record.runId,
        record.caseId,
        record.op,
        record.target,
        record.before,
        record.after,
        record.net,
        record.verified ? 1 : 0,
        record.createdAt
      );
  }

  listKnowledge(filter: KnowledgeFilter = {}): KnowledgeRecord[] {
    const clauses: string[] = ["verified = 1"];
    const params: Array<string | number> = [];
    if (filter.op) {
      clauses.push("op = ?");
      params.push(filter.op);
    }
    if (filter.target) {
      clauses.push("target = ?");
      params.push(filter.target);
    }
    if (filter.caseId) {
      clauses.push("case_id = ?");
      params.push(filter.caseId);
    }
    if (filter.net) {
      clauses.push("net = ?");
      params.push(filter.net);
    }
    const limit = Math.min(Math.max(filter.limit ?? 20, 1), 200);
    const rows = this.db
      .prepare(
        `SELECT * FROM knowledge WHERE ${clauses.join(" AND ")} ORDER BY created_at DESC LIMIT ${limit}`
      )
      .all(...params) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      runId: String(row.run_id),
      caseId: String(row.case_id),
      op: String(row.op),
      target: String(row.target),
      before: String(row.before),
      after: String(row.after),
      net: String(row.net),
      verified: Number(row.verified) === 1,
      createdAt: String(row.created_at)
    }));
  }

  close(): void {
    this.db.close();
  }
}

function rowToRun(row: Record<string, unknown>): Run {
  return {
    id: String(row.id),
    caseId: String(row.case_id),
    model: String(row.model),
    mode: String(row.mode) as Run["mode"],
    status: String(row.status) as RunStatus,
    startedAt: String(row.started_at),
    finishedAt: row.finished_at ? String(row.finished_at) : undefined,
    result: row.result ? (String(row.result) as Run["result"]) : undefined
  };
}
