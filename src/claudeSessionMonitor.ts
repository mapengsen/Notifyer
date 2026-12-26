import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import {
  isClaudeMainTaskCompletion,
  projectNameFromCwd,
  shouldNotifySessionCompletion,
  truncate,
} from "./core";
import { focusClaudePage, notifyDesktop } from "./notify";
import { SessionActivity, SessionActivityTracker } from "./sessionActivity";
import { findRemoteHome, SessionLogMonitor } from "./sessionLogs";

interface ClaudeTracker {
  activity: SessionActivityTracker;
  uri: vscode.Uri;
  sessionId?: string;
  cwd?: string;
  isSidechain: boolean;
}

export class ClaudeSessionMonitor extends SessionLogMonitor<ClaudeTracker> {
  public constructor(onActivity: (activity: SessionActivity, remove?: boolean) => void = () => {}) {
    super("claude", onActivity);
  }

  protected async resolveRoots(active: () => boolean): Promise<vscode.Uri[]> {
    const root = await resolveClaudeProjectsRootUri(active);
    return root ? [root] : [];
  }

  protected createTracker(uri: vscode.Uri): ClaudeTracker {
    return {
      activity: new SessionActivityTracker("claude", uri.toString(), this.onActivity),
      uri, isSidechain: false,
    };
  }

  protected processRecord(tracker: ClaudeTracker, record: Record<string, unknown>, emitNotifications: boolean): void {
    tracker.activity.consume(record, emitNotifications);

    tracker.sessionId = stringValue(record.sessionId) ?? tracker.sessionId;
    tracker.cwd = stringValue(record.cwd) ?? tracker.cwd;
    if (record.isSidechain === true || stringValue(record.agent_id) || stringValue(record.agentId)) {
      tracker.isSidechain = true;
    }
    const turnId = tracker.activity.completedTurnId;
    if (!isClaudeMainTaskCompletion(record) || tracker.isSidechain || !turnId) return;

    const sessionId = tracker.sessionId ?? inferSessionId(tracker.uri);
    const eventId = `${sessionId}:${turnId}`;
    if (this.processedEventIds.has(eventId)) return;
    this.processedEventIds.add(eventId);

    const cwd = tracker.cwd;
    if (!matchesCurrentWorkspace(cwd)) return;

    const shouldNotify = shouldNotifySessionCompletion(
      emitNotifications,
      this.shouldNotifyInitialScan(),
    );
    if (!shouldNotify) return;

    const projectName = projectNameFromCwd(cwd);
    const detail = summarizeClaudeAssistant(record);
    const title = `Claude 主任务已完成 · ${projectName}`;
    const message = detail || "任务已完成";
    void notifyDesktop(title, message, "info", "claude", {
      hideTitle: true,
      focus: focusClaudePage,
      workspacePath: cwd,
      projectHint: projectName,
      deduplicationKey: `claude:${eventId}`,
    }).then((result) => {
      if (result.delivered) this.notificationCount += 1;
    });
  }

  private shouldNotifyInitialScan(): boolean {
    return vscode.workspace
      .getConfiguration("codexTaskCompanion.claude")
      .get<boolean>("notifyInitialScan", false);
  }
}

async function resolveClaudeProjectsRootUri(active: () => boolean): Promise<vscode.Uri | undefined> {
  const config = vscode.workspace.getConfiguration("codexTaskCompanion.claude");
  const configured = config.get<string>("projectsRoot", "").trim();
  if (configured) return resolveConfiguredRoot(configured, active);

  const folder = vscode.workspace.workspaceFolders?.[0];
  if (folder?.uri.scheme !== "file" && folder?.uri) {
    const home = await findRemoteHome(folder.uri, [".claude", "projects"], active);
    return home ? vscode.Uri.joinPath(home, ".claude", "projects") : undefined;
  }

  const configDir = process.env.CLAUDE_CONFIG_DIR?.trim() || path.join(os.homedir(), ".claude");
  return vscode.Uri.file(path.join(configDir, "projects"));
}

async function resolveConfiguredRoot(value: string, active: () => boolean): Promise<vscode.Uri> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (folder?.uri.scheme !== "file" && folder?.uri) {
    if (value.startsWith("~")) {
      const home = await findRemoteHome(folder.uri, [".claude", "projects"], active);
      return home ? vscode.Uri.joinPath(home, ...splitSegments(value.slice(1))) : folder.uri;
    }
    if (value.startsWith("/")) return folder.uri.with({ path: value.replace(/\\/g, "/") });
    return vscode.Uri.joinPath(folder.uri, ...splitSegments(value));
  }

  if (isWindowsAbsolute(value) || path.isAbsolute(value)) return vscode.Uri.file(value);
  return vscode.Uri.file(path.join(os.homedir(), value));
}

function summarizeClaudeAssistant(record: Record<string, unknown>): string {
  const message = asRecord(record.message);
  const content = message.content;
  if (typeof content === "string") return truncate(content);
  if (!Array.isArray(content)) return "任务已完成";
  const text = content
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && !Array.isArray(item))
    .map((item) => stringValue(item.text))
    .filter((value): value is string => Boolean(value))
    .join(" ");
  return truncate(text || "任务已完成");
}

function matchesCurrentWorkspace(cwd: string | undefined): boolean {
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (!folders.length || !cwd) return true;
  const candidate = normalizePath(cwd);
  return folders.some((folder) => {
    const root = normalizePath(folder.uri.scheme === "file" ? folder.uri.fsPath : folder.uri.path);
    return root === candidate || candidate.startsWith(`${root}/`) || root.startsWith(`${candidate}/`);
  });
}

function normalizePath(value: string): string {
  let normalized = value.trim().replace(/\\/g, "/").replace(/\/+/g, "/").replace(/\/$/, "");
  if (/^[A-Za-z]:/.test(normalized)) normalized = normalized.toLowerCase();
  return normalized || "/";
}

function inferSessionId(uri: vscode.Uri): string {
  const match = uri.path.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.jsonl)?$/i);
  return match?.[1] ?? path.basename(uri.path, path.extname(uri.path));
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function isWindowsAbsolute(value: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(value);
}

function splitSegments(value: string): string[] {
  return value.split(/[\\/]+/).filter(Boolean);
}
