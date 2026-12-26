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
exports.ClaudeSessionMonitor = void 0;
const os = __importStar(require("node:os"));
const path = __importStar(require("node:path"));
const vscode = __importStar(require("vscode"));
const core_1 = require("./core");
const notify_1 = require("./notify");
const sessionActivity_1 = require("./sessionActivity");
const sessionLogs_1 = require("./sessionLogs");
class ClaudeSessionMonitor extends sessionLogs_1.SessionLogMonitor {
    constructor(onActivity = () => { }) {
        super("claude", onActivity);
    }
    async resolveRoots(active) {
        const root = await resolveClaudeProjectsRootUri(active);
        return root ? [root] : [];
    }
    createTracker(uri) {
        return {
            activity: new sessionActivity_1.SessionActivityTracker("claude", uri.toString(), this.onActivity),
            uri, isSidechain: false,
        };
    }
    processRecord(tracker, record, emitNotifications) {
        tracker.activity.consume(record, emitNotifications);
        tracker.sessionId = stringValue(record.sessionId) ?? tracker.sessionId;
        tracker.cwd = stringValue(record.cwd) ?? tracker.cwd;
        if (record.isSidechain === true || stringValue(record.agent_id) || stringValue(record.agentId)) {
            tracker.isSidechain = true;
        }
        const turnId = tracker.activity.completedTurnId;
        if (!(0, core_1.isClaudeMainTaskCompletion)(record) || tracker.isSidechain || !turnId)
            return;
        const sessionId = tracker.sessionId ?? inferSessionId(tracker.uri);
        const eventId = `${sessionId}:${turnId}`;
        if (this.processedEventIds.has(eventId))
            return;
        this.processedEventIds.add(eventId);
        const cwd = tracker.cwd;
        if (!matchesCurrentWorkspace(cwd))
            return;
        const shouldNotify = (0, core_1.shouldNotifySessionCompletion)(emitNotifications, this.shouldNotifyInitialScan());
        if (!shouldNotify)
            return;
        const projectName = (0, core_1.projectNameFromCwd)(cwd);
        const detail = summarizeClaudeAssistant(record);
        const title = `Claude 主任务已完成 · ${projectName}`;
        const message = detail || "任务已完成";
        void (0, notify_1.notifyDesktop)(title, message, "info", "claude", {
            hideTitle: true,
            focus: notify_1.focusClaudePage,
            workspacePath: cwd,
            projectHint: projectName,
            deduplicationKey: `claude:${eventId}`,
        }).then((result) => {
            if (result.delivered)
                this.notificationCount += 1;
        });
    }
    shouldNotifyInitialScan() {
        return vscode.workspace
            .getConfiguration("codexTaskCompanion.claude")
            .get("notifyInitialScan", false);
    }
}
exports.ClaudeSessionMonitor = ClaudeSessionMonitor;
async function resolveClaudeProjectsRootUri(active) {
    const config = vscode.workspace.getConfiguration("codexTaskCompanion.claude");
    const configured = config.get("projectsRoot", "").trim();
    if (configured)
        return resolveConfiguredRoot(configured, active);
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (folder?.uri.scheme !== "file" && folder?.uri) {
        const home = await (0, sessionLogs_1.findRemoteHome)(folder.uri, [".claude", "projects"], active);
        return home ? vscode.Uri.joinPath(home, ".claude", "projects") : undefined;
    }
    const configDir = process.env.CLAUDE_CONFIG_DIR?.trim() || path.join(os.homedir(), ".claude");
    return vscode.Uri.file(path.join(configDir, "projects"));
}
async function resolveConfiguredRoot(value, active) {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (folder?.uri.scheme !== "file" && folder?.uri) {
        if (value.startsWith("~")) {
            const home = await (0, sessionLogs_1.findRemoteHome)(folder.uri, [".claude", "projects"], active);
            return home ? vscode.Uri.joinPath(home, ...splitSegments(value.slice(1))) : folder.uri;
        }
        if (value.startsWith("/"))
            return folder.uri.with({ path: value.replace(/\\/g, "/") });
        return vscode.Uri.joinPath(folder.uri, ...splitSegments(value));
    }
    if (isWindowsAbsolute(value) || path.isAbsolute(value))
        return vscode.Uri.file(value);
    return vscode.Uri.file(path.join(os.homedir(), value));
}
function summarizeClaudeAssistant(record) {
    const message = asRecord(record.message);
    const content = message.content;
    if (typeof content === "string")
        return (0, core_1.truncate)(content);
    if (!Array.isArray(content))
        return "任务已完成";
    const text = content
        .filter((item) => Boolean(item) && typeof item === "object" && !Array.isArray(item))
        .map((item) => stringValue(item.text))
        .filter((value) => Boolean(value))
        .join(" ");
    return (0, core_1.truncate)(text || "任务已完成");
}
function matchesCurrentWorkspace(cwd) {
    const folders = vscode.workspace.workspaceFolders ?? [];
    if (!folders.length || !cwd)
        return true;
    const candidate = normalizePath(cwd);
    return folders.some((folder) => {
        const root = normalizePath(folder.uri.scheme === "file" ? folder.uri.fsPath : folder.uri.path);
        return root === candidate || candidate.startsWith(`${root}/`) || root.startsWith(`${candidate}/`);
    });
}
function normalizePath(value) {
    let normalized = value.trim().replace(/\\/g, "/").replace(/\/+/g, "/").replace(/\/$/, "");
    if (/^[A-Za-z]:/.test(normalized))
        normalized = normalized.toLowerCase();
    return normalized || "/";
}
function inferSessionId(uri) {
    const match = uri.path.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\.jsonl)?$/i);
    return match?.[1] ?? path.basename(uri.path, path.extname(uri.path));
}
function asRecord(value) {
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}
function stringValue(value) {
    return typeof value === "string" && value.trim() ? value : undefined;
}
function isWindowsAbsolute(value) {
    return /^[A-Za-z]:[\\/]/.test(value);
}
function splitSegments(value) {
    return value.split(/[\\/]+/).filter(Boolean);
}
