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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const fs = __importStar(require("node:fs"));
const os = __importStar(require("node:os"));
const node_module_1 = require("node:module");
const path = __importStar(require("node:path"));
const vm = __importStar(require("node:vm"));
const node_test_1 = __importDefault(require("node:test"));
/** Run the production monitor against a remote filesystem, without a live VS Code host. */
function fixture(provider = "codex", settings = {}, watch = false) {
    const home = "/data/home/mapengsen";
    const workspace = `${home}/opticaldna_pixel`;
    const root = `${home}/.${provider === "claude" ? "claude/projects" : "codex/sessions"}`;
    const authority = "ssh-remote+server";
    let clock = Date.now();
    class Uri {
        path;
        scheme;
        authority;
        constructor(path, scheme = "vscode-remote", authority = "ssh-remote+server") {
            this.path = path;
            this.scheme = scheme;
            this.authority = authority;
        }
        with(value) { return new Uri(value.path, this.scheme, this.authority); }
        toString() { return `${this.scheme}://${this.authority}${this.path}`; }
        static joinPath(base, ...segments) { return base.with({ path: path.posix.join(base.path, ...segments) }); }
        static file(value) { return new Uri(value, "file", ""); }
        get fsPath() { return this.path; }
    }
    const nodes = new Map();
    const directory = (name) => {
        if (nodes.has(name))
            return;
        nodes.set(name, { type: 2, text: "", mtime: clock });
        if (name !== "/")
            directory(path.posix.dirname(name));
    };
    directory(root);
    directory(workspace);
    const reads = [];
    const metadata = [];
    const watchers = new Set();
    const timers = new Set();
    let beforeRead;
    const activities = [];
    const notifications = [];
    const api = { Uri, FileType: { File: 1, Directory: 2 }, RelativePattern: class {
        },
        workspace: { workspaceFolders: [{ uri: settings.sessionsRoot ? Uri.file(workspace) : new Uri(workspace) }],
            getConfiguration: () => ({ get: (key, fallback) => settings[key] ?? fallback }),
            createFileSystemWatcher: () => {
                if (!watch)
                    throw new Error("No events");
                let listener;
                return {
                    onDidCreate() { }, onDidDelete() { },
                    onDidChange(callback) { listener = callback; watchers.add(callback); },
                    dispose() { watchers.delete(listener); },
                };
            },
            fs: {
                readDirectory: async (uri) => {
                    metadata.push(uri.path);
                    if (uri.scheme === "file" && uri.path === settings.sessionsRoot) {
                        return fs.readdirSync(uri.fsPath).map((name) => [name, 1]);
                    }
                    if (uri.scheme !== "vscode-remote" || !nodes.has(uri.path))
                        throw new Error("Missing directory");
                    return [...nodes].filter(([name]) => name !== uri.path && path.posix.dirname(name) === uri.path)
                        .map(([name, node]) => [path.posix.basename(name), node.type]);
                },
                stat: async (uri) => {
                    metadata.push(uri.path);
                    if (uri.scheme === "file") {
                        const stat = fs.statSync(uri.fsPath);
                        return { type: 1, size: stat.size, mtime: stat.mtimeMs };
                    }
                    const node = uri.scheme === "vscode-remote" && nodes.get(uri.path);
                    if (!node)
                        throw new Error("Missing file");
                    return { type: node.type, size: Buffer.byteLength(node.text), mtime: node.mtime };
                },
                readFile: async (uri) => {
                    const node = nodes.get(uri.path);
                    strict_1.default.ok(node);
                    reads.push(uri.path);
                    await beforeRead?.();
                    return Buffer.from(node.text);
                },
            },
        },
    };
    const file = path.resolve(__dirname, provider === "claude" ? "../claudeSessionMonitor.js" : "../sessionMonitor.js");
    const localRequire = (0, node_module_1.createRequire)(file);
    function load(filename) {
        const module = { exports: {} };
        vm.runInNewContext(fs.readFileSync(filename, "utf8"), { exports: module.exports, module, Buffer, console,
            Date: { now: () => clock, parse: Date.parse }, process: { env: {} },
            setInterval: (callback) => { timers.add(callback); return callback; },
            clearInterval: (callback) => timers.delete(callback),
            require: (name) => name === "vscode" ? api : name === "./notify" ? {
                notifyDesktop: async (title) => { notifications.push(title); return { delivered: true, outcome: "delivered" }; },
            } : name === "./sessionLogs" ? load(localRequire.resolve(name)) : localRequire(name),
        });
        return module.exports;
    }
    const Monitor = load(file)[provider === "claude" ? "ClaudeSessionMonitor" : "CodexSessionMonitor"];
    const monitor = new Monitor((activity) => activities.push(activity));
    const event = (type, turnId = "turn-old", extra = {}) => ({ type: "event_msg", timestamp: new Date(clock).toISOString(),
        payload: { type, turn_id: turnId, ...extra } });
    const meta = (id = "session-old") => ({ type: "session_meta", payload: { id, cwd: workspace, source: "vscode" } });
    const write = (name, records, mtime = clock, newline = "\n") => {
        directory(path.posix.dirname(name));
        nodes.set(name, { type: 1, text: records.map((record) => JSON.stringify(record)).join(newline) + newline, mtime });
    };
    const append = (name, records, newline = "\n") => {
        const node = nodes.get(name);
        node.text += records.map((record) => JSON.stringify(record)).join(newline) + newline;
        node.mtime = ++clock;
        for (const notify of watchers)
            notify(new Uri(name));
    };
    return { root, home, authority, reads, activities, notifications, monitor, event, meta, write, append,
        metadata, watchers, timers, onRead: (fn) => { beforeRead = fn; },
        now: () => clock, advance: (ms) => { clock += ms; }, tick: () => monitor.poll(true) };
}
(0, node_test_1.default)("Codex monitor reconciles superseded historical questions and isolates live questions by conversation", async () => {
    const f = fixture();
    const last = (id) => f.activities.filter((activity) => activity.sessionId === id).at(-1);
    const file = `${f.root}/2026/09/17/resumed.jsonl`, other = `${f.root}/2026/10/29/other.jsonl`;
    const request = (turnId) => ({ type: "response_item", payload: { type: "function_call", name: "request_user_input_async", call_id: "shared-call-id",
            arguments: JSON.stringify({ questions: [{ title: "Continue?" }] }), internal_chat_message_metadata_passthrough: { turn_id: turnId } } });
    const human = (turnId) => ({ type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: "New instructions" }],
            internal_chat_message_metadata_passthrough: { turn_id: turnId } } });
    const accepted = { type: "response_item", payload: { type: "function_call_output", call_id: "shared-call-id", output: '{"accepted":true}' } };
    f.write(file, [f.meta(), f.event("task_started", "old"), request("old"), accepted, f.event("task_complete", "old"),
        f.event("task_started", "new"), human("new"), f.event("task_complete", "new")]);
    f.write(other, [f.meta("other"), f.event("task_started", "other-turn"), request("other-turn"), accepted]);
    try {
        await f.monitor.start();
        strict_1.default.equal(last("session-old")?.attention, undefined);
        strict_1.default.equal(last("other")?.attention?.count, 1);
        strict_1.default.equal(f.notifications.length, 0);
        f.append(file, [f.event("task_started", "live"), human("live"), request("live"), accepted]);
        await f.tick();
        strict_1.default.equal(last("session-old")?.attention?.count, 1);
        f.append(file, [f.event("task_started", "next")]);
        await f.tick();
        strict_1.default.equal(last("session-old")?.attention?.count, 1);
        f.append(file, [human("next")]);
        await f.tick();
        strict_1.default.equal(last("session-old")?.attention, undefined);
        strict_1.default.equal(last("other")?.attention?.count, 1);
    }
    finally {
        f.monitor.dispose();
    }
});
(0, node_test_1.default)("Claude monitor suppresses premature notifications and notifies once for the final human task", async () => {
    const f = fixture("claude");
    const file = `${f.root}/project/session.jsonl`;
    const row = (type, uuid, content, extra = {}) => ({ type, uuid, sessionId: "session", cwd: `${f.home}/opticaldna_pixel`,
        timestamp: new Date(f.now()).toISOString(), message: { content }, ...extra });
    const end = (uuid) => row("assistant", uuid, [{ type: "text", text: "Report" }], { message: { stop_reason: "end_turn" } });
    f.write(file, [row("user", "historical", "Earlier task"), end("old-end")]);
    try {
        await f.monitor.start();
        strict_1.default.equal(f.notifications.length, 0);
        f.append(file, [row("user", "human", "Build figures"),
            row("assistant", "launch", [{ type: "tool_use", id: "tool", name: "Agent", input: { run_in_background: "true" } }]),
            row("user", "launched", [{ type: "tool_result", tool_use_id: "tool", content: "launched" }], { toolUseResult: { isAsync: true, status: "async_launched", agentId: "agent" } }),
            end("waiting")]);
        await f.tick();
        strict_1.default.equal(f.activities.at(-1)?.status, "running");
        strict_1.default.equal(f.notifications.length, 0);
        f.append(file, [row("user", "notice", "<task-notification><task-id>agent</task-id><status>completed</status></task-notification>")]);
        await f.tick();
        strict_1.default.equal(f.activities.at(-1)?.turnId, "human");
        strict_1.default.equal(f.notifications.length, 0);
        f.append(file, [end("final-thinking"), end("final-text")]);
        await f.tick();
        strict_1.default.equal(f.activities.at(-1)?.status, "completed");
        strict_1.default.equal(f.activities.at(-1)?.title, "Build figures");
        strict_1.default.equal(f.notifications.length, 1);
        await f.tick();
        strict_1.default.equal(f.notifications.length, 1);
    }
    finally {
        f.monitor.dispose();
    }
});
(0, node_test_1.default)("mounted remote home and resumed old-date logs are monitored by modification time", async () => {
    const f = fixture();
    const old = `${f.root}/2026/09/17/rollout-old.jsonl`;
    const cold = `${f.root}/2026/09/12/rollout-cold.jsonl`;
    f.write(old, [f.meta(), f.event("task_started"), f.event("task_complete")]);
    f.write(cold, [f.meta("cold")], f.now() - 8 * 86_400_000);
    try {
        await f.monitor.start();
        const diagnostics = f.monitor.getDiagnostics();
        strict_1.default.ok(diagnostics.sessionsRoots.includes(`vscode-remote://${f.authority}${f.root}`));
        strict_1.default.equal(diagnostics.trackedFileCount, 1);
        strict_1.default.deepEqual(f.reads, [old]); // Inactive history is inspected only through metadata.
        strict_1.default.equal(f.activities.at(-1)?.status, "completed");
        strict_1.default.equal(f.activities.at(-1)?.live, false);
        strict_1.default.equal(f.notifications.length, 0);
        f.append(old, [f.event("task_started", "new-turn"), f.event("user_message", "new-turn", { message: "继续当前项目" })]);
        await f.tick();
        strict_1.default.equal(f.activities.at(-1)?.status, "running");
        strict_1.default.equal(f.activities.at(-1)?.turnId, "new-turn");
        strict_1.default.equal(f.activities.at(-1)?.title, "继续当前项目");
        strict_1.default.equal(f.activities.at(-1)?.live, true);
        f.append(old, [f.event("task_complete", "new-turn")]);
        await f.tick();
        strict_1.default.equal(f.activities.at(-1)?.status, "completed");
        strict_1.default.equal(f.notifications.length, 1);
        await f.tick();
        strict_1.default.equal(f.notifications.length, 1);
    }
    finally {
        f.monitor.dispose();
    }
});
(0, node_test_1.default)("a previously inactive log resumes without replaying historical completions as new reminders", async () => {
    const f = fixture();
    const old = `${f.root}/2026/09/17/rollout-old.jsonl`;
    f.write(old, [f.meta(), f.event("task_started"), f.event("user_message", "turn-old", { message: "旧消息含中文 🧬" }),
        f.event("task_complete")], f.now() - 8 * 86_400_000, "\r\n");
    try {
        await f.monitor.start();
        strict_1.default.equal(f.monitor.getDiagnostics().trackedFileCount, 0);
        strict_1.default.equal(f.reads.length, 0);
        f.append(old, [f.event("task_started", "new-turn"), f.event("user_message", "new-turn", { message: "新的运行轮次" })], "\r\n");
        await f.tick();
        strict_1.default.equal(f.activities.at(-1)?.status, "running");
        strict_1.default.equal(f.activities.at(-1)?.turnId, "new-turn");
        strict_1.default.equal(f.notifications.length, 0);
        strict_1.default.ok(f.activities.filter((activity) => activity.turnId === "turn-old").every((activity) => !activity.live));
        f.append(old, [f.event("task_complete", "new-turn")], "\r\n");
        await f.tick();
        strict_1.default.equal(f.notifications.length, 1);
        strict_1.default.equal(f.activities.at(-1)?.turnId, "new-turn");
        strict_1.default.equal(f.activities.at(-1)?.status, "completed");
    }
    finally {
        f.monitor.dispose();
    }
});
(0, node_test_1.default)("unfinished history stays hidden until new activity is observed in the old conversation", async () => {
    const f = fixture();
    const old = `${f.root}/2026/09/17/rollout-old.jsonl`;
    f.write(old, [f.meta(), f.event("task_started"), f.event("user_message", "turn-old", { message: "原来的问题" })]);
    try {
        await f.monitor.start();
        strict_1.default.equal(f.activities.at(-1)?.status, "unknown");
        strict_1.default.equal(f.activities.at(-1)?.live, false);
        f.append(old, [{ type: "response_item", payload: { type: "reasoning" } }]);
        await f.tick();
        strict_1.default.equal(f.activities.at(-1)?.status, "running");
        strict_1.default.equal(f.activities.at(-1)?.live, true);
        strict_1.default.equal(f.notifications.length, 0);
    }
    finally {
        f.monitor.dispose();
    }
});
(0, node_test_1.default)("a shortened replacement log does not reuse an inactive file's historical byte boundary", async () => {
    const f = fixture();
    const old = `${f.root}/2026/09/17/rollout-old.jsonl`;
    f.write(old, [f.meta(), f.event("task_started"), f.event("user_message", "turn-old", { message: "x".repeat(2000) }),
        f.event("task_complete")], f.now() - 8 * 86_400_000);
    try {
        await f.monitor.start();
        f.write(old, [f.meta("replacement"), f.event("task_started", "replacement-turn")]);
        await f.tick();
        strict_1.default.equal(f.activities.at(-1)?.sessionId, "replacement");
        strict_1.default.equal(f.activities.at(-1)?.turnId, "replacement-turn");
        strict_1.default.equal(f.activities.at(-1)?.status, "running");
        strict_1.default.equal(f.notifications.length, 0);
    }
    finally {
        f.monitor.dispose();
    }
});
const day = 86_400_000;
(0, node_test_1.default)("local appends read just the delta, retaining partial UTF-8 until a newline arrives", async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "notifyer-log-"));
    const file = path.join(folder, "local.jsonl");
    const local = fixture("codex", { sessionsRoot: folder });
    const header = [local.meta(), local.event("task_started")].map((row) => JSON.stringify(row)).join("\n") + "\n";
    const message = Buffer.from(JSON.stringify(local.event("user_message", "turn-old", { message: "中文问题" })) + "\r\n");
    const part = message.indexOf("中") + 1;
    try {
        fs.writeFileSync(file, header);
        await local.monitor.start();
        strict_1.default.equal(local.monitor.getDiagnostics().bytesRead, Buffer.byteLength(header));
        fs.appendFileSync(file, Uint8Array.from(message.subarray(0, part)));
        await local.tick();
        strict_1.default.equal(local.activities.length, 1);
        strict_1.default.equal(local.monitor.getDiagnostics().bytesRead, Buffer.byteLength(header) + part);
        fs.appendFileSync(file, Uint8Array.from(message.subarray(part)));
        await local.tick();
        strict_1.default.equal(local.activities.at(-1)?.title, "中文问题");
        strict_1.default.equal(local.monitor.getDiagnostics().bytesRead, Buffer.byteLength(header) + part + message.length);
    }
    finally {
        local.monitor.dispose();
        fs.unlinkSync(file);
        fs.rmdirSync(folder);
    }
});
for (const provider of ["codex", "claude"]) {
    (0, node_test_1.default)(provider + " stays idle when disabled", async () => {
        const f = fixture(provider, { enabled: false }, true);
        await f.monitor.start();
        await f.tick();
        strict_1.default.equal(f.metadata.length, 0);
        strict_1.default.equal(f.timers.size, 0);
        strict_1.default.equal(f.watchers.size, 0);
        strict_1.default.equal(f.monitor.getDiagnostics().running, false);
    });
    (0, node_test_1.default)(provider + " applies the selected rolling window before downloading logs", async () => {
        const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../../package.json"), "utf8"));
        const setting = manifest.contributes.configuration.properties["codexTaskCompanion." + provider + ".sessionLookbackDays"];
        strict_1.default.equal(setting.default, 1);
        strict_1.default.deepEqual(setting.enum, [1, 7, 30, 0]);
        for (const days of [undefined, 1, 7, 30, 0, -1, 2]) {
            const f = fixture(provider, { sessionLookbackDays: days });
            const ages = [0, day, day + 1, 2 * day, 7 * day, 7 * day + 1, 30 * day, 30 * day + 1, 365 * day];
            const file = (age) => f.root + "/old-folder/" + age + ".jsonl";
            for (const age of ages)
                f.write(file(age), [{}], f.now() - age);
            try {
                await f.monitor.start();
                await f.tick();
                const limit = days === 0 ? Infinity : days && days > 0 ? days : 1;
                strict_1.default.deepEqual(f.reads.sort(), ages.filter((age) => age <= limit * day).map(file).sort());
                strict_1.default.equal(f.notifications.length, 0);
            }
            finally {
                f.monitor.dispose();
            }
        }
    });
    (0, node_test_1.default)(provider + " stops during a pending read without reviving a poller or touching more files", async () => {
        const f = fixture(provider, {}, true);
        for (const name of ["one", "two"])
            f.write(f.root + "/" + name + ".jsonl", [f.meta(), f.event("task_started")]);
        let resume;
        const pending = new Promise((resolve) => { resume = resolve; });
        let reading;
        const started = new Promise((resolve) => { reading = resolve; });
        f.onRead(() => { reading(); return pending; });
        await f.tick();
        strict_1.default.equal(f.metadata.length, 0);
        const scan = f.monitor.start();
        await started;
        f.monitor.stop();
        const count = f.metadata.length;
        resume();
        await scan;
        await f.tick();
        strict_1.default.equal(f.metadata.length, count);
        strict_1.default.equal(f.reads.length, 1);
        strict_1.default.equal(f.activities.length, 0);
        strict_1.default.equal(f.timers.size, 0);
        strict_1.default.equal(f.watchers.size, 0);
        strict_1.default.equal(f.monitor.getDiagnostics().running, false);
        strict_1.default.equal(f.monitor.getDiagnostics().trackedFileCount, 0);
    });
    (0, node_test_1.default)(provider + " watches changes without repeatedly scanning directories and disposes subscriptions", async () => {
        const f = fixture(provider, {}, true);
        const file = f.root + "/active.jsonl";
        f.write(file, [{}]);
        await f.monitor.start();
        strict_1.default.equal(f.watchers.size > 0, true);
        f.metadata.length = 0;
        await f.tick();
        strict_1.default.equal(f.metadata.length, 0);
        f.append(file, [{}]);
        await f.tick();
        strict_1.default.deepEqual(f.metadata, [file]);
        strict_1.default.deepEqual(f.reads, [file, file]);
        f.advance(61_000);
        await f.tick();
        strict_1.default.ok(f.metadata.includes(f.root));
        f.monitor.stop();
        f.metadata.length = 0;
        f.append(file, [{}]);
        await f.tick();
        strict_1.default.deepEqual(f.metadata, []);
        strict_1.default.equal(f.watchers.size, 0);
        strict_1.default.equal(f.timers.size, 0);
    });
    (0, node_test_1.default)(provider + " skips expired events inside a recently changed log and all mode includes them", async () => {
        for (const days of [1, 0]) {
            const f = fixture(provider, { sessionLookbackDays: days, notifyInitialScan: true });
            const old = new Date(f.now() - 3 * day).toISOString();
            const rows = provider === "codex"
                ? [f.meta(), { ...f.event("task_complete", "past"), timestamp: old }, f.event("task_complete", "recent")]
                : ["past", "recent"].flatMap((uuid, index) => {
                    const timestamp = index === 0 ? old : new Date(f.now()).toISOString();
                    return [{ type: "user", uuid, timestamp, sessionId: "a", message: { content: "Task" } },
                        { type: "assistant", uuid: uuid + "-end", timestamp, sessionId: "a", message: { stop_reason: "end_turn" } }];
                });
            f.write(f.root + "/session.jsonl", rows);
            await f.monitor.start();
            strict_1.default.equal(f.notifications.length, days === 0 ? 2 : 1);
            f.monitor.stop();
        }
    });
}
(0, node_test_1.default)("Claude cold resume and stop/start skip earlier completions, including work done while stopped", async () => {
    const f = fixture("claude");
    const file = f.root + "/old.jsonl";
    const rows = (uuid) => [
        { type: "user", uuid, sessionId: "old", message: { content: "之前的问题" } },
        { type: "assistant", uuid: uuid + "-reply", sessionId: "old", message: { stop_reason: "end_turn" } },
    ];
    f.write(file, rows("cold"), f.now() - 2 * day, "\r\n");
    await f.monitor.start();
    strict_1.default.equal(f.reads.length, 0);
    f.append(file, rows("new"), "\r\n");
    await f.tick();
    strict_1.default.equal(f.notifications.length, 1);
    strict_1.default.ok(f.activities.every((a) => a.turnId === "new"));
    f.monitor.stop();
    f.append(file, rows("paused"));
    await f.monitor.start();
    strict_1.default.equal(f.notifications.length, 1);
    f.append(file, rows("live"));
    await f.tick();
    strict_1.default.equal(f.notifications.length, 2);
    f.monitor.dispose();
});
