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
exports.SessionLogMonitor = void 0;
exports.findRemoteHome = findRemoteHome;
const promises_1 = require("node:fs/promises");
const path = __importStar(require("node:path"));
const vscode = __importStar(require("vscode"));
const core_1 = require("./core");
class Scan {
    roots = [];
    polling = false;
    timer;
    watchers = [];
    changed = new Map();
    nextDiscovery = 0;
    files = new Map();
    inactiveSizes = new Map();
    bytesRead = 0;
}
/** A run owns its timers, watchers and offsets. Stopping invalidates outstanding filesystem promises. */
class SessionLogMonitor {
    provider;
    onActivity;
    run;
    lastError = "";
    pollCount = 0;
    notificationCount = 0;
    processedEventIds = new Set();
    constructor(provider, onActivity) {
        this.provider = provider;
        this.onActivity = onActivity;
    }
    config() {
        return vscode.workspace.getConfiguration("codexTaskCompanion." + this.provider);
    }
    lookbackDays() {
        const value = this.config().get("sessionLookbackDays", 1);
        // Keep previously configured custom day counts. Only an explicit zero means all.
        return Number.isInteger(value) && value >= 0 && value <= 30 ? value : 1;
    }
    getDiagnostics() {
        const roots = this.run?.roots.map((uri) => uri.toString()) ?? [];
        return {
            running: Boolean(this.run),
            ...(this.provider === "codex" ? { sessionsRoot: roots[0] ?? "", sessionsRoots: roots } : { projectsRoot: roots[0] ?? "" }),
            sessionLookbackDays: this.lookbackDays(),
            trackedFileCount: this.run?.files.size ?? 0,
            bytesRead: this.run?.bytesRead ?? 0,
            processedEventCount: this.processedEventIds.size,
            pollCount: this.pollCount, notificationCount: this.notificationCount, lastError: this.lastError,
        };
    }
    async start() {
        this.stop();
        if (!this.config().get("enabled", true))
            return;
        const run = new Scan();
        this.run = run;
        await this.poll(false);
        if (this.run !== run)
            return;
        const period = Math.max(500, this.config().get("sessionPollMs", 1500));
        run.timer = setInterval(() => void this.poll(true), period);
    }
    stop() {
        const run = this.run;
        this.run = undefined;
        if (run?.timer)
            clearInterval(run.timer);
        for (const watcher of run?.watchers ?? [])
            watcher.dispose();
        this.processedEventIds.clear();
    }
    dispose() { this.stop(); }
    watch(run, root) {
        try {
            const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(root, "**/*.[jJ][sS][oO][nN][lL]"));
            run.watchers.push(watcher);
            const mark = (uri) => run.changed.set(uri.toString(), uri);
            watcher.onDidCreate(mark);
            watcher.onDidChange(mark);
            watcher.onDidDelete((uri) => {
                const key = uri.toString();
                run.files.delete(key);
                run.inactiveSizes.delete(key);
                run.changed.delete(key);
            });
        }
        catch { /* Providers without file events use the original polling fallback. */ }
    }
    async poll(live) {
        const run = this.run;
        if (!run || run.polling)
            return;
        run.polling = true;
        this.pollCount++;
        const active = () => this.run === run;
        try {
            if (!run.roots.length) {
                run.roots = await this.resolveRoots(active);
                if (!active() || !run.roots.length)
                    return;
                for (const root of run.roots)
                    this.watch(run, root);
                live = false;
            }
            const days = this.lookbackDays();
            const now = Date.now();
            const cutoff = days === 0 ? -Infinity : now - days * 86_400_000;
            const candidates = run.changed;
            run.changed = new Map();
            // File events cover resumed conversations in old folders too. Reconcile
            // occasionally for dropped events, instead of walking history every tick.
            if (now >= run.nextDiscovery || run.watchers.length !== run.roots.length) {
                for (const root of run.roots)
                    await collectLogs(root, candidates, active);
                run.nextDiscovery = Date.now() + 60_000;
            }
            const files = [...candidates.values()];
            this.lastError = "";
            for (let index = 0; active() && index < files.length; index += 16) {
                const batch = await Promise.all(files.slice(index, index + 16).map(async (uri) => {
                    try {
                        return { uri, stat: await vscode.workspace.fs.stat(uri) };
                    }
                    catch {
                        return undefined;
                    } // A log may disappear during discovery.
                }));
                for (const file of batch) {
                    if (!active())
                        return;
                    if (!file)
                        continue;
                    const { uri, stat } = file;
                    const key = uri.toString();
                    if (stat.mtime < cutoff) {
                        run.inactiveSizes.set(key, stat.size);
                        run.files.delete(key);
                        continue;
                    }
                    if (!live)
                        run.inactiveSizes.set(key, stat.size);
                    try {
                        await this.refresh(run, uri, stat, cutoff, live);
                    }
                    catch (error) {
                        if (!active())
                            return;
                        this.lastError = String(error);
                        run.changed.set(key, uri);
                    }
                }
            }
        }
        catch (error) {
            if (active())
                this.lastError = String(error);
        }
        finally {
            run.polling = false;
        }
    }
    async refresh(run, uri, stat, cutoff, live) {
        const key = uri.toString();
        const previous = run.files.get(key);
        if (previous && previous.size === stat.size && previous.mtime === stat.mtime)
            return;
        const replaced = previous && stat.size <= previous.size;
        const offset = !previous || replaced ? 0 : previous.offset;
        let bytes;
        if (uri.scheme === "file") {
            const handle = await (0, promises_1.open)(uri.fsPath, "r");
            try {
                if (this.run !== run)
                    return;
                const buffer = new Uint8Array(stat.size - offset);
                const result = await handle.read(buffer, 0, buffer.length, offset);
                bytes = Buffer.from(buffer.buffer, 0, result.bytesRead);
                if (bytes.length !== buffer.length)
                    run.changed.set(key, uri);
            }
            finally {
                await handle.close();
            }
            run.bytesRead += bytes.length;
        }
        else {
            // VS Code's remote FileSystem exposes readFile only. Slice bytes before
            // decoding, so an append never re-parses the already consumed prefix.
            const data = await vscode.workspace.fs.readFile(uri);
            run.bytesRead += data.byteLength;
            if (data.byteLength < stat.size) {
                run.changed.set(key, uri);
                return;
            }
            bytes = Buffer.from(data.buffer, data.byteOffset + offset, stat.size - offset);
            if (data.byteLength > stat.size)
                run.changed.set(key, uri);
        }
        if (this.run !== run)
            return;
        if (replaced)
            previous.tracker.activity.reset();
        const tracker = previous && !replaced ? previous.tracker : this.createTracker(uri);
        const baseline = run.inactiveSizes.get(key) ?? 0;
        run.inactiveSizes.delete(key);
        // When a cold file resumes, its old prefix is not a source of live
        // notifications, even if the user has opted into initial-scan reminders.
        const boundary = live && baseline > 0 && baseline <= stat.size
            ? bytes.subarray(0, baseline).lastIndexOf(10) + 1 : 0;
        let start = 0;
        for (let end = bytes.indexOf(10); end >= 0; end = bytes.indexOf(10, start)) {
            const line = bytes.toString("utf8", start, end);
            start = end + 1;
            let record;
            try {
                record = JSON.parse(line);
            }
            catch {
                continue;
            }
            if (!record || typeof record !== "object")
                continue;
            const historical = start <= boundary || (!previous && recordTime(record) < cutoff);
            if (historical) {
                // Retain routing and child classification even when the first turn
                // predates the selected range. Never replay its messages or questions.
                if (this.provider === "codex" && record.type !== "session_meta")
                    continue;
                if (this.provider === "claude") {
                    const { sessionId, cwd, isSidechain, agentId, agent_id } = record;
                    record = { sessionId, cwd, isSidechain, agentId, agent_id };
                }
            }
            this.processRecord(tracker, record, live && !historical && !(replaced && stat.size === previous.size));
        }
        if (!live || (replaced && stat.size === previous.size))
            tracker.activity.flushBaseline();
        run.files.set(key, { tracker, offset: offset + start, size: offset + bytes.length, mtime: stat.mtime });
    }
}
exports.SessionLogMonitor = SessionLogMonitor;
function recordTime(record) {
    const time = record.timestamp;
    if (typeof time === "number")
        return time > 1e11 ? time : time * 1000;
    return typeof time === "string" ? Date.parse(time) : NaN;
}
async function collectLogs(folder, files, active) {
    if (!active())
        return;
    let entries;
    try {
        entries = await vscode.workspace.fs.readDirectory(folder);
    }
    catch {
        return;
    }
    for (const [name, type] of entries) {
        if (!active())
            return;
        const uri = vscode.Uri.joinPath(folder, name);
        if (type & vscode.FileType.SymbolicLink)
            continue;
        if (type & vscode.FileType.Directory)
            await collectLogs(uri, files, active);
        else if ((type & vscode.FileType.File) && /\.jsonl$/i.test(name))
            files.set(uri.toString(), uri);
    }
}
async function findRemoteHome(reference, segments, active) {
    const candidates = new Set();
    const inferred = (0, core_1.remoteHomeFromWorkspacePath)(reference.path);
    if (inferred)
        candidates.add(inferred);
    candidates.add("/root");
    for (const base of ["/home", "/Users"]) {
        if (!active())
            return;
        try {
            for (const [name, type] of await vscode.workspace.fs.readDirectory(reference.with({ path: base }))) {
                if (type & vscode.FileType.Directory)
                    candidates.add(path.posix.join(base, name));
            }
        }
        catch { /* The provider may not expose these directories. */ }
    }
    for (const candidate of candidates) {
        if (!active())
            return;
        const home = reference.with({ path: candidate });
        try {
            const stat = await vscode.workspace.fs.stat(vscode.Uri.joinPath(home, ...segments));
            if (stat.type & vscode.FileType.Directory)
                return home;
        }
        catch { /* Try the next candidate. */ }
    }
}
