import * as path from "path";
import * as os from "os";
import * as vscode from "vscode";
import {
  buildTokenDelta,
  mergeChildSessionClassification,
  normalizeTimestamp,
  normalizeTokenUsage,
  projectNameFromCwd,
  shouldNotifySessionCompletion,
  truncate,
  workspacePathsOverlap,
  type TokenUsage,
} from "./core";
import { notifyDesktop } from "./notify";
import { SessionActivity, SessionActivityTracker } from "./sessionActivity";
import { findRemoteHome, SessionLogMonitor } from "./sessionLogs";

interface TurnState {
  cwd?: string;
  userMessage?: string;
  lastAgentMessage?: string;
  errorMessage?: string;
  model?: string;
  tokenUsage?: TokenUsage;
}

interface Tracker {
  activity: SessionActivityTracker;
  uri: vscode.Uri;
  sessionId?: string;
  cwd?: string;
  isChild: boolean;
  activeTurnId?: string;
  latestTokenUsage?: TokenUsage;
  lastCompletedTokenUsage?: TokenUsage;
  turns: Map<string, TurnState>;
}

interface CompletionPayload {
  id: string;
  title: string;
  message: string;
  level: "info" | "error";
  sessionId: string;
  turnId: string;
  projectName: string;
  cwd?: string;
}

export class CodexSessionMonitor extends SessionLogMonitor<Tracker> {
  public constructor(onActivity: (activity: SessionActivity, remove?: boolean) => void = () => {}) {
    super("codex", onActivity);
  }
  private skippedChildCount = 0;
  private skippedWorkspaceCount = 0;
  private skippedInitialScanCount = 0;
  private lastCompletionEvent: Record<string, unknown> | undefined;

  public override stop(): void {
    super.stop();
    this.skippedChildCount = 0;
    this.skippedWorkspaceCount = 0;
    this.skippedInitialScanCount = 0;
    this.lastCompletionEvent = undefined;
  }

  public override getDiagnostics(): Record<string, unknown> {
    return {
      ...super.getDiagnostics(),
      skippedChildCount: this.skippedChildCount,
      skippedWorkspaceCount: this.skippedWorkspaceCount,
      skippedInitialScanCount: this.skippedInitialScanCount,
      lastCompletionEvent: this.lastCompletionEvent,
    };
  }

  protected resolveRoots(active: () => boolean): Promise<vscode.Uri[]> {
    return resolveSessionsRootUris(active);
  }

  protected createTracker(uri: vscode.Uri): Tracker {
    return {
      activity: new SessionActivityTracker("codex", uri.toString(), this.onActivity),
      uri, isChild: false, turns: new Map(),
    };
  }

  protected processRecord(tracker: Tracker, record: Record<string, unknown>, emitNotifications: boolean): void {
    tracker.activity.consume(record, emitNotifications);

    if (record.type === "session_meta") {
      const meta = asRecord(record.payload);
      tracker.sessionId = stringValue(meta.session_id) ?? stringValue(meta.id);
      tracker.cwd = stringValue(meta.cwd) ?? tracker.cwd;
      tracker.isChild = mergeChildSessionClassification(tracker.isChild, meta);
      return;
    }

    if (record.type === "turn_context") {
      const payload = asRecord(record.payload);
      const turnId = stringValue(payload.turn_id);
      if (!turnId) return;
      tracker.activeTurnId = turnId;
      const turn = this.getTurn(tracker, turnId);
      turn.cwd = stringValue(payload.cwd) ?? turn.cwd;
      turn.model = stringValue(payload.model) ?? turn.model;
      return;
    }

    if (record.type !== "event_msg") return;
    const payload = asRecord(record.payload);
    const payloadType = stringValue(payload.type);
    if (!payloadType) return;
    const turnId = stringValue(payload.turn_id) ?? tracker.activeTurnId;
    const turn = turnId ? this.getTurn(tracker, turnId) : undefined;

    if (payloadType === "task_started" && turnId) {
      tracker.activeTurnId = turnId;
      return;
    }
    if (payloadType === "user_message" && turn) {
      turn.userMessage = stringValue(payload.message) ?? turn.userMessage;
      return;
    }
    if (payloadType === "agent_message" && turn) {
      turn.lastAgentMessage = stringValue(payload.message) ?? turn.lastAgentMessage;
      return;
    }
    if (payloadType === "error" && turn) {
      turn.errorMessage = stringValue(payload.message) ?? turn.errorMessage;
      return;
    }
    if (payloadType === "token_count") {
      const usage = normalizeTokenUsage(asRecord(payload.info).total_token_usage);
      if (usage) {
        tracker.latestTokenUsage = usage;
        if (turn) turn.tokenUsage = usage;
      }
      return;
    }
    if (payloadType !== "task_complete" || !turnId) return;

    const sessionId = tracker.sessionId ?? inferSessionId(tracker.uri);
    const eventId = `${sessionId}:${turnId}`;
    const completedAt = normalizeTimestamp(payload.completed_at) ?? normalizeTimestamp(record.timestamp);
    if (tracker.isChild) {
      this.skippedChildCount += 1;
      this.lastCompletionEvent = {
        eventId,
        outcome: "skipped-child-session",
        completedAt: completedAt ?? "",
        sessionFile: tracker.uri.toString(),
      };
      return;
    }
    if (this.processedEventIds.has(eventId)) return;
    this.processedEventIds.add(eventId);

    const cwd = turn?.cwd ?? tracker.cwd;
    if (!matchesCurrentWorkspace(cwd)) {
      this.skippedWorkspaceCount += 1;
      this.lastCompletionEvent = {
        eventId,
        outcome: "skipped-workspace-mismatch",
        completedAt: completedAt ?? "",
        cwd: cwd ?? "",
        sessionFile: tracker.uri.toString(),
      };
      return;
    }

    const shouldNotify = shouldNotifySessionCompletion(
      emitNotifications,
      this.shouldNotifyInitialScan(),
    );
    if (!shouldNotify) {
      this.skippedInitialScanCount += 1;
      this.lastCompletionEvent = {
        eventId,
        outcome: "skipped-initial-scan",
        completedAt: completedAt ?? "",
        cwd: cwd ?? "",
        sessionFile: tracker.uri.toString(),
      };
      return;
    }

    const level = turn?.errorMessage ? "error" : "info";
    const projectName = projectNameFromCwd(cwd);
    const title = level === "error" ? `Codex 主任务失败 · ${projectName}` : `Codex 主任务已完成 · ${projectName}`;
    const detail = truncate(turn?.lastAgentMessage ?? turn?.errorMessage ?? turn?.userMessage ?? "任务已完成");
    const message = detail || "任务已完成";
    const completion: CompletionPayload = {
      id: eventId,
      title,
      message,
      level,
      sessionId,
      turnId,
      projectName,
      cwd,
    };
    this.lastCompletionEvent = {
      eventId,
      outcome: "notification-requested",
      completedAt: completedAt ?? "",
      cwd: cwd ?? "",
      sessionFile: tracker.uri.toString(),
    };
    void notifyDesktop(completion.title, completion.message, completion.level, "codex", {
      hideTitle: true,
      workspacePath: completion.cwd,
      projectHint: completion.projectName,
      deduplicationKey: `codex:${completion.id}`,
    }).then((result) => {
      if (result.delivered) this.notificationCount += 1;
      if (this.lastCompletionEvent?.eventId !== eventId) return;
      this.lastCompletionEvent = {
        ...this.lastCompletionEvent,
        outcome: result.outcome,
      };
    });
  }

  private getTurn(tracker: Tracker, turnId: string): TurnState {
    const existing = tracker.turns.get(turnId);
    if (existing) return existing;
    const created: TurnState = {};
    tracker.turns.set(turnId, created);
    return created;
  }

  private shouldNotifyInitialScan(): boolean {
    return vscode.workspace
      .getConfiguration("codexTaskCompanion.codex")
      .get<boolean>("notifyInitialScan", false);
  }
}

async function resolveSessionsRootUris(active: () => boolean): Promise<vscode.Uri[]> {
  const config = vscode.workspace.getConfiguration("codexTaskCompanion.codex");
  const configured = config.get<string>("sessionsRoot", "").trim();
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (configured) return [await resolveConfiguredRoot(configured, active, folder?.uri)];

  const roots: vscode.Uri[] = [];
  if (folder?.uri.scheme !== "file" && folder?.uri) {
    const remoteHome = await findRemoteHome(folder.uri, [".codex", "sessions"], active);
    if (remoteHome) roots.push(vscode.Uri.joinPath(remoteHome, ".codex", "sessions"));
  }

  const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
  roots.push(vscode.Uri.file(path.join(codexHome, "sessions")));
  const unique = new Map<string, vscode.Uri>();
  for (const root of roots) unique.set(root.toString(), root);
  return [...unique.values()];
}

async function resolveConfiguredRoot(value: string, active: () => boolean, reference?: vscode.Uri): Promise<vscode.Uri> {
  if (reference?.scheme !== "file" && reference) {
    if (value.startsWith("~")) {
      const home = await findRemoteHome(reference, [".codex", "sessions"], active);
      return home ? vscode.Uri.joinPath(home, ...splitSegments(value.slice(1))) : reference;
    }
    if (value.startsWith("/")) return reference.with({ path: value.replace(/\\/g, "/") });
    return vscode.Uri.joinPath(reference, ...splitSegments(value));
  }
  const base = process.env.CODEX_HOME || os.homedir();
  if (value.startsWith("~")) return vscode.Uri.file(path.join(os.homedir(), value.slice(1)));
  if (path.isAbsolute(value)) return vscode.Uri.file(value);
  return vscode.Uri.file(path.join(reference?.fsPath ?? base, value));
}

function matchesCurrentWorkspace(cwd: string | undefined): boolean {
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (!folders.length || !cwd) return true;
  return folders.some((folder) => {
    const root = folder.uri.scheme === "file" ? folder.uri.fsPath : folder.uri.path;
    return workspacePathsOverlap(root, cwd);
  });
}

function inferSessionId(uri: vscode.Uri): string {
  const match = uri.path.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.jsonl)?$/i);
  return match?.[1] ?? path.basename(uri.path, path.extname(uri.path));
}

function splitSegments(value: string): string[] {
  return value.split(/[\\/]+/).filter(Boolean);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}
