"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.CodexSessionMonitor = void 0;
const path = __importStar(require("path"));
const os = __importStar(require("os"));
const vscode = __importStar(require("vscode"));
const core_1 = require("./core");
const notify_1 = require("./notify");
const sessionActivity_1 = require("./sessionActivity");
const sessionLogs_1 = require("./sessionLogs");
class CodexSessionMonitor extends sessionLogs_1.SessionLogMonitor {
    constructor(onActivity = () => { }) {
        super("codex", onActivity);
    }
    skippedChildCount = 0;
    skippedWorkspaceCount = 0;
    skippedInitialScanCount = 0;
    lastCompletionEvent;
    stop() {
        super.stop();
        this.skippedChildCount = 0;
        this.skippedWorkspaceCount = 0;
        this.skippedInitialScanCount = 0;
        this.lastCompletionEvent = undefined;
    }
    getDiagnostics() {
        return {
            ...super.getDiagnostics(),
            skippedChildCount: this.skippedChildCount,
            skippedWorkspaceCount: this.skippedWorkspaceCount,
            skippedInitialScanCount: this.skippedInitialScanCount,
            lastCompletionEvent: this.lastCompletionEvent,
        };
    }
    resolveRoots(active) {
        return resolveSessionsRootUris(active);
    }
    createTracker(uri) {
        return {
            activity: new sessionActivity_1.SessionActivityTracker("codex", uri.toString(), this.onActivity),
            uri, isChild: false, turns: new Map(),
        };
    }
    processRecord(tracker, record, emitNotifications) {
        tracker.activity.consume(record, emitNotifications);
        if (record.type === "session_meta") {
            const meta = asRecord(record.payload);
            tracker.sessionId = stringValue(meta.session_id) ?? stringValue(meta.id);
            tracker.cwd = stringValue(meta.cwd) ?? tracker.cwd;
            tracker.isChild = (0, core_1.mergeChildSessionClassification)(tracker.isChild, meta);
            return;
        }
        if (record.type === "turn_context") {
            const payload = asRecord(record.payload);
            const turnId = stringValue(payload.turn_id);
            if (!turnId)
                return;
            tracker.activeTurnId = turnId;
            const turn = this.getTurn(tracker, turnId);
            turn.cwd = stringValue(payload.cwd) ?? turn.cwd;
            turn.model = stringValue(payload.model) ?? turn.model;
            return;
        }
        if (record.type !== "event_msg")
            return;
        const payload = asRecord(record.payload);
        const payloadType = stringValue(payload.type);
        if (!payloadType)
            return;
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
            const usage = (0, core_1.normalizeTokenUsage)(asRecord(payload.info).total_token_usage);
            if (usage) {
                tracker.latestTokenUsage = usage;
                if (turn)
                    turn.tokenUsage = usage;
            }
            return;
        }
        if (payloadType !== "task_complete" || !turnId)
            return;
        const sessionId = tracker.sessionId ?? inferSessionId(tracker.uri);
        const eventId = `${sessionId}:${turnId}`;
        const completedAt = (0, core_1.normalizeTimestamp)(payload.completed_at) ?? (0, core_1.normalizeTimestamp)(record.timestamp);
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
        if (this.processedEventIds.has(eventId))
            return;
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
        const shouldNotify = (0, core_1.shouldNotifySessionCompletion)(emitNotifications, this.shouldNotifyInitialScan());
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
        const projectName = (0, core_1.projectNameFromCwd)(cwd);
        const title = level === "error" ? `Codex 主任务失败 · ${projectName}` : `Codex 主任务已完成 · ${projectName}`;
        const detail = (0, core_1.truncate)(turn?.lastAgentMessage ?? turn?.errorMessage ?? turn?.userMessage ?? "任务已完成");
        const message = detail || "任务已完成";
        const completion = {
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
        void (0, notify_1.notifyDesktop)(completion.title, completion.message, completion.level, "codex", {
            hideTitle: true,
            workspacePath: completion.cwd,
            projectHint: completion.projectName,
            deduplicationKey: `codex:${completion.id}`,
        }).then((result) => {
            if (result.delivered)
                this.notificationCount += 1;
            if (this.lastCompletionEvent?.eventId !== eventId)
                return;
            this.lastCompletionEvent = {
                ...this.lastCompletionEvent,
                outcome: result.outcome,
            };
        });
    }
    getTurn(tracker, turnId) {
        const existing = tracker.turns.get(turnId);
        if (existing)
            return existing;
        const created = {};
        tracker.turns.set(turnId, created);
        return created;
    }
    shouldNotifyInitialScan() {
        return vscode.workspace
            .getConfiguration("codexTaskCompanion.codex")
            .get("notifyInitialScan", false);
    }
}
exports.CodexSessionMonitor = CodexSessionMonitor;
async function resolveSessionsRootUris(active) {
    const config = vscode.workspace.getConfiguration("codexTaskCompanion.codex");
    const configured = config.get("sessionsRoot", "").trim();
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (configured)
        return [await resolveConfiguredRoot(configured, active, folder?.uri)];
    const roots = [];
    if (folder?.uri.scheme !== "file" && folder?.uri) {
        const remoteHome = await (0, sessionLogs_1.findRemoteHome)(folder.uri, [".codex", "sessions"], active);
        if (remoteHome)
            roots.push(vscode.Uri.joinPath(remoteHome, ".codex", "sessions"));
    }
    const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), ".codex");
    roots.push(vscode.Uri.file(path.join(codexHome, "sessions")));
    const unique = new Map();
    for (const root of roots)
        unique.set(root.toString(), root);
    return [...unique.values()];
}
async function resolveConfiguredRoot(value, active, reference) {
    if (reference?.scheme !== "file" && reference) {
        if (value.startsWith("~")) {
            const home = await (0, sessionLogs_1.findRemoteHome)(reference, [".codex", "sessions"], active);
            return home ? vscode.Uri.joinPath(home, ...splitSegments(value.slice(1))) : reference;
        }
        if (value.startsWith("/"))
            return reference.with({ path: value.replace(/\\/g, "/") });
        return vscode.Uri.joinPath(reference, ...splitSegments(value));
    }
    const base = process.env.CODEX_HOME || os.homedir();
    if (value.startsWith("~"))
        return vscode.Uri.file(path.join(os.homedir(), value.slice(1)));
    if (path.isAbsolute(value))
        return vscode.Uri.file(value);
    return vscode.Uri.file(path.join(reference?.fsPath ?? base, value));
}
function matchesCurrentWorkspace(cwd) {
    const folders = vscode.workspace.workspaceFolders ?? [];
    if (!folders.length || !cwd)
        return true;
    return folders.some((folder) => {
        const root = folder.uri.scheme === "file" ? folder.uri.fsPath : folder.uri.path;
        return (0, core_1.workspacePathsOverlap)(root, cwd);
    });
}
function inferSessionId(uri) {
    const match = uri.path.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.jsonl)?$/i);
    return match?.[1] ?? path.basename(uri.path, path.extname(uri.path));
}
function splitSegments(value) {
    return value.split(/[\\/]+/).filter(Boolean);
}
function asRecord(value) {
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}
function stringValue(value) {
    return typeof value === "string" && value.trim() ? value : undefined;
}
