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
const node_events_1 = require("node:events");
const fs = __importStar(require("node:fs"));
const node_module_1 = require("node:module");
const os = __importStar(require("node:os"));
const path = __importStar(require("node:path"));
const node_test_1 = __importDefault(require("node:test"));
const vm = __importStar(require("node:vm"));
/** Exercise real startup/commands with a fake native helper, without opening UI. */
function fixture(options = {}) {
    const storage = fs.mkdtempSync(path.join(os.tmpdir(), "notifyer-startup-"));
    const root = path.join(storage, "floating-panel");
    fs.mkdirSync(root);
    const heartbeat = path.join(root, "panel-heartbeat.json");
    const control = path.join(root, "control.json");
    const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value));
    if (options.oldShow)
        write(control, { type: "show", id: "old-show", requestedAt: Date.now() - 3600000 });
    if (options.visible !== undefined) {
        write(control, { type: "show", id: "shared", requestedAt: Date.now() - 60000 });
        write(heartbeat, { pid: 42, version: "test", updatedAt: Date.now(), visible: options.visible, controlId: "shared" });
    }
    const running = new Set();
    const started = [];
    const intervals = new Set();
    const status = { command: "", tooltip: "", show() { }, dispose() { } };
    let enabled = options.enabled ?? true;
    const spawns = [];
    const callbacks = new Map();
    const changes = [];
    const disposable = { dispose() { } };
    const api = {
        StatusBarAlignment: { Right: 1 }, ConfigurationTarget: { Global: 1 }, env: {},
        window: { createStatusBarItem: () => status,
            createOutputChannel: () => ({ appendLine() { }, dispose() { } }), state: { focused: true } },
        workspace: { name: "Project", workspaceFolders: [{ uri: { scheme: "file", fsPath: "C:/project", toString: () => "file:///C:/project" } }],
            getConfiguration: (section) => ({
                get: (name, fallback) => section === "codexTaskCompanion.floatingWindow" && name === "enabled" ? enabled : fallback,
                update: async (_, value) => { enabled = value; changes.forEach((callback) => callback({ affectsConfiguration: (name) => name === "codexTaskCompanion.floatingWindow.enabled" })); },
            }), onDidChangeConfiguration: (callback) => { changes.push(callback); return disposable; } },
        commands: { registerCommand: (name, callback) => { callbacks.set(name, callback); return disposable; } },
    };
    const context = { globalStorageUri: { fsPath: storage }, extensionPath: "C:/installed/Notifyer", extension: { packageJSON: { version: "0.4.30" } }, subscriptions: [] };
    const file = path.resolve(__dirname, "../floatingPanel.js");
    const localRequire = (0, node_module_1.createRequire)(file);
    const module = { exports: {} };
    vm.runInNewContext(fs.readFileSync(file, "utf8"), { module, exports: module.exports, console, Date,
        process: { platform: options.platform ?? "win32", pid: 42, env: { SystemRoot: "C:\\Windows" } },
        setInterval: (fn) => { intervals.add(fn); return fn; }, clearInterval: (fn) => intervals.delete(fn), setTimeout, clearTimeout,
        require: (name) => {
            if (name === "vscode")
                return api;
            if (name === "./notify")
                return { areDesktopNotificationsEnabled: () => false, getNotificationDiagnostics: () => ({}) };
            if (name === "./sessionViewMonitor")
                return { SessionViewMonitor: class {
                        constructor() { running.add("view"); }
                        dispose() { running.delete("view"); }
                        getDiagnostics() { return {}; }
                    } };
            if (name === "./sessionNavigator")
                return {};
            if (name === "./sessionSelection")
                return {};
            if (name === "node:child_process")
                return { spawn: (_, args) => {
                        spawns.push(args);
                        write(heartbeat, { pid: 42, version: "test", updatedAt: Date.now(), visible: !args.includes("-StartHidden"), controlId: JSON.parse(fs.readFileSync(control, "utf8")).id });
                        const stream = () => Object.assign(new node_events_1.EventEmitter(), { setEncoding() { } });
                        return Object.assign(new node_events_1.EventEmitter(), { stdout: stream(), stderr: stream(), unref() { } });
                    } };
            return localRequire(name);
        },
    });
    function monitor(provider) {
        return class {
            start() { running.add(provider); started.push(provider); }
            stop() { running.delete(provider); }
            dispose() { this.stop(); }
        };
    }
    const extension = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, "../extension.js"), "utf8"), {
        module: extension, exports: extension.exports, require: (name) => {
            if (name === "vscode")
                return api;
            if (name === "./floatingPanel")
                return module.exports;
            if (name === "./sessionMonitor")
                return { CodexSessionMonitor: monitor("codex") };
            if (name === "./claudeSessionMonitor")
                return { ClaudeSessionMonitor: monitor("claude") };
            if (name === "./terminalMonitor")
                return { TerminalMonitor: class extends monitor("terminal") {
                        constructor() { super(); this.start(); }
                    } };
            if (name === "./notify")
                return { initializeNotifications() { }, watchNotificationWindow() {
                        running.add("focus");
                        return { dispose() { running.delete("focus"); } };
                    } };
            throw new Error(name);
        },
    });
    extension.exports.activate(context);
    return { root, heartbeat, control, spawns, running, started, status, intervals,
        change: (key) => changes.forEach((change) => change({ affectsConfiguration: (name) => name === "codexTaskCompanion." + key })),
        command: (name) => callbacks.get("codexTaskCompanion." + name)(),
        close: () => {
            context.subscriptions.forEach((item) => item.dispose());
            strict_1.default.equal(running.size, 0);
            strict_1.default.equal(intervals.size, 0);
            strict_1.default.equal(path.resolve(path.dirname(storage)), path.resolve(os.tmpdir()));
            fs.rmSync(storage, { recursive: true, force: true });
        } };
}
(0, node_test_1.default)("idle startup and configuration edits create no scanner, timer, provider reader or helper", () => {
    for (const options of [{}, { oldShow: true }, { visible: false }, { enabled: false }]) {
        const f = fixture(options);
        try {
            f.change("claude.sessionLookbackDays");
            f.change("codex.enabled");
            strict_1.default.equal(f.running.size, 0);
            strict_1.default.equal(f.intervals.size, 0);
            strict_1.default.equal(f.spawns.length, 0);
            strict_1.default.equal(f.started.length, 0);
            strict_1.default.equal(fs.existsSync(path.join(f.root, "windows")), false);
            strict_1.default.equal(f.status.command, "codexTaskCompanion.toggleMonitoring");
            strict_1.default.match(f.status.tooltip, /开始/);
        }
        finally {
            f.close();
        }
    }
});
(0, node_test_1.default)("status bar starts once and stops all monitors, including when the panel setting was disabled", async () => {
    for (const enabled of [true, false]) {
        const f = fixture({ enabled });
        try {
            await f.command("toggleMonitoring");
            await f.command("startMonitoring");
            strict_1.default.equal(f.spawns.length, 1);
            strict_1.default.equal(f.spawns[0].includes("-StartHidden"), false);
            strict_1.default.deepEqual([...f.running].sort(), ["claude", "codex", "focus", "terminal", "view"]);
            strict_1.default.equal(f.started.length, 3);
            strict_1.default.match(f.status.tooltip, /停止/);
            f.change("claude.sessionLookbackDays");
            strict_1.default.equal(f.started.at(-1), "claude");
            strict_1.default.equal(f.started.length, 4);
            await f.command("toggleMonitoring");
            strict_1.default.equal(f.running.size, 0);
            strict_1.default.equal(f.intervals.size, 0);
            strict_1.default.equal(JSON.parse(fs.readFileSync(f.control, "utf8")).type, "hide");
            f.change("claude.enabled");
            strict_1.default.equal(f.started.length, 4);
            fs.unlinkSync(f.heartbeat);
            await f.command("showFloatingWindow");
            strict_1.default.equal(f.running.size, 5);
            await f.command("hideFloatingWindow");
            strict_1.default.equal(f.running.size, 0);
        }
        finally {
            f.close();
        }
    }
});
(0, node_test_1.default)("local control events synchronize other windows and the panel X without an idle poller", async () => {
    const f = fixture();
    const waitFor = async (count) => {
        for (let i = 0; i < 100 && f.running.size !== count; i++)
            await new Promise((resolve) => setTimeout(resolve, 10));
        strict_1.default.equal(f.running.size, count);
    };
    try {
        fs.writeFileSync(f.control, JSON.stringify({ id: "open", type: "show", requestedAt: Date.now() }));
        fs.writeFileSync(f.heartbeat, JSON.stringify({ pid: 42, visible: true, updatedAt: Date.now(), controlId: "open" }));
        await waitFor(5);
        fs.writeFileSync(f.control, JSON.stringify({ id: "close", type: "hide", requestedAt: Date.now() }));
        await waitFor(0);
        strict_1.default.equal(f.intervals.size, 0);
        strict_1.default.equal(f.spawns.length, 0);
    }
    finally {
        f.close();
    }
});
(0, node_test_1.default)("joining a visible shared panel starts monitoring, and losing the helper stops it", () => {
    const f = fixture({ visible: true });
    try {
        strict_1.default.equal(f.running.size, 5);
        fs.unlinkSync(f.heartbeat);
        for (const tick of f.intervals)
            tick();
        strict_1.default.equal(f.running.size, 0);
        strict_1.default.equal(f.spawns.length, 0);
        strict_1.default.equal(f.intervals.size, 0);
    }
    finally {
        f.close();
    }
});
(0, node_test_1.default)("platforms without the helper can explicitly start and stop from the status bar", async () => {
    const f = fixture({ platform: "linux" });
    try {
        strict_1.default.equal(f.running.size, 0);
        await f.command("startMonitoring");
        strict_1.default.deepEqual([...f.running].sort(), ["claude", "codex", "focus", "terminal"]);
        await f.command("stopMonitoring");
        strict_1.default.equal(f.running.size, 0);
        strict_1.default.equal(f.spawns.length, 0);
    }
    finally {
        f.close();
    }
});
