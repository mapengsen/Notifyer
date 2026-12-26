import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import test from "node:test";
import * as vm from "node:vm";

/** Exercise real startup/commands with a fake native helper, without opening UI. */
function fixture(options: { enabled?: boolean; visible?: boolean; oldShow?: boolean; platform?: string } = {}) {
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), "notifyer-startup-"));
  const root = path.join(storage, "floating-panel");
  fs.mkdirSync(root);
  const heartbeat = path.join(root, "panel-heartbeat.json");
  const control = path.join(root, "control.json");
  const write = (file: string, value: unknown) => fs.writeFileSync(file, JSON.stringify(value));
  if (options.oldShow) write(control, { type: "show", id: "old-show", requestedAt: Date.now() - 3600000 });
  if (options.visible !== undefined) {
    write(control, { type: "show", id: "shared", requestedAt: Date.now() - 60000 });
    write(heartbeat, { pid: 42, version: "test", updatedAt: Date.now(), visible: options.visible, controlId: "shared" });
  }
  const running = new Set<string>();
  const started: string[] = [];
  const intervals = new Set<() => void>();
  const status = { command: "", tooltip: "", show() {}, dispose() {} };
  let enabled = options.enabled ?? true;
  const spawns: string[][] = [];
  const callbacks = new Map<string, () => Promise<void>>();
  const changes: Array<(event: { affectsConfiguration: (name: string) => boolean }) => void> = [];
  const disposable = { dispose() {} };
  const api = {
    StatusBarAlignment: { Right: 1 }, ConfigurationTarget: { Global: 1 }, env: {},
    window: { createStatusBarItem: () => status,
      createOutputChannel: () => ({ appendLine() {}, dispose() {} }), state: { focused: true } },
    workspace: { name: "Project", workspaceFolders: [{ uri: { scheme: "file", fsPath: "C:/project", toString: () => "file:///C:/project" } }],
      getConfiguration: (section: string) => ({
        get: (name: string, fallback: unknown) => section === "codexTaskCompanion.floatingWindow" && name === "enabled" ? enabled : fallback,
        update: async (_: string, value: boolean) => { enabled = value; changes.forEach((callback) => callback({ affectsConfiguration: (name) => name === "codexTaskCompanion.floatingWindow.enabled" })); },
      }), onDidChangeConfiguration: (callback: (event: any) => void) => { changes.push(callback); return disposable; } },
    commands: { registerCommand: (name: string, callback: () => Promise<void>) => { callbacks.set(name, callback); return disposable; } },
  };
  const context = { globalStorageUri: { fsPath: storage }, extensionPath: "C:/installed/Notifyer", extension: { packageJSON: { version: "0.4.30" } }, subscriptions: [] as { dispose(): void }[] };
  const file = path.resolve(__dirname, "../floatingPanel.js");
  const localRequire = createRequire(file);
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(file, "utf8"), { module, exports: module.exports, console, Date,
    process: { platform: options.platform ?? "win32", pid: 42, env: { SystemRoot: "C:\\Windows" } },
    setInterval: (fn: () => void) => { intervals.add(fn); return fn; }, clearInterval: (fn: () => void) => intervals.delete(fn), setTimeout, clearTimeout,
    require: (name: string) => {
      if (name === "vscode") return api;
      if (name === "./notify") return { areDesktopNotificationsEnabled: () => false, getNotificationDiagnostics: () => ({}) };
      if (name === "./sessionViewMonitor") return { SessionViewMonitor: class { constructor() { running.add("view"); } dispose() { running.delete("view"); } getDiagnostics() { return {}; } } };
      if (name === "./sessionNavigator") return {};
      if (name === "./sessionSelection") return {};
      if (name === "node:child_process") return { spawn: (_: string, args: string[]) => {
        spawns.push(args);
        write(heartbeat, { pid: 42, version: "test", updatedAt: Date.now(), visible: !args.includes("-StartHidden"), controlId: JSON.parse(fs.readFileSync(control, "utf8")).id });
        const stream = () => Object.assign(new EventEmitter(), { setEncoding() {} });
        return Object.assign(new EventEmitter(), { stdout: stream(), stderr: stream(), unref() {} });
      } };
      return localRequire(name);
    },
  });
  function monitor(provider: string) {
    return class {
      start() { running.add(provider); started.push(provider); }
      stop() { running.delete(provider); }
      dispose() { this.stop(); }
    };
  }
  const extension = { exports: {} };
  vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, "../extension.js"), "utf8"), {
    module: extension, exports: extension.exports, require: (name: string) => {
      if (name === "vscode") return api;
      if (name === "./floatingPanel") return module.exports;
      if (name === "./sessionMonitor") return { CodexSessionMonitor: monitor("codex") };
      if (name === "./claudeSessionMonitor") return { ClaudeSessionMonitor: monitor("claude") };
      if (name === "./terminalMonitor") return { TerminalMonitor: class extends monitor("terminal") { constructor() { super(); this.start(); } } };
      if (name === "./notify") return { initializeNotifications() {}, watchNotificationWindow() {
        running.add("focus");
        return { dispose() { running.delete("focus"); } };
      } };
      throw new Error(name);
    },
  });
  (extension.exports as any).activate(context);
  return { root, heartbeat, control, spawns, running, started, status, intervals,
    change: (key: string) => changes.forEach((change) => change({ affectsConfiguration: (name) => name === "codexTaskCompanion." + key })),
    command: (name: string) => callbacks.get("codexTaskCompanion." + name)!(),
    close: () => {
      context.subscriptions.forEach((item) => item.dispose());
      assert.equal(running.size, 0);
      assert.equal(intervals.size, 0);
      assert.equal(path.resolve(path.dirname(storage)), path.resolve(os.tmpdir()));
      fs.rmSync(storage, { recursive: true, force: true });
    } };
}

test("idle startup and configuration edits create no scanner, timer, provider reader or helper", () => {
  for (const options of [{}, { oldShow: true }, { visible: false }, { enabled: false }]) {
    const f = fixture(options);
    try {
      f.change("claude.sessionLookbackDays");
      f.change("codex.enabled");
      assert.equal(f.running.size, 0);
      assert.equal(f.intervals.size, 0);
      assert.equal(f.spawns.length, 0);
      assert.equal(f.started.length, 0);
      assert.equal(fs.existsSync(path.join(f.root, "windows")), false);
      assert.equal(f.status.command, "codexTaskCompanion.toggleMonitoring");
      assert.match(f.status.tooltip, /开始/);
    } finally { f.close(); }
  }
});

test("status bar starts once and stops all monitors, including when the panel setting was disabled", async () => {
  for (const enabled of [true, false]) {
    const f = fixture({ enabled });
    try {
      await f.command("toggleMonitoring");
      await f.command("startMonitoring");
      assert.equal(f.spawns.length, 1);
      assert.equal(f.spawns[0].includes("-StartHidden"), false);
      assert.deepEqual([...f.running].sort(), ["claude", "codex", "focus", "terminal", "view"]);
      assert.equal(f.started.length, 3);
      assert.match(f.status.tooltip, /停止/);
      f.change("claude.sessionLookbackDays");
      assert.equal(f.started.at(-1), "claude");
      assert.equal(f.started.length, 4);
      await f.command("toggleMonitoring");
      assert.equal(f.running.size, 0);
      assert.equal(f.intervals.size, 0);
      assert.equal(JSON.parse(fs.readFileSync(f.control, "utf8")).type, "hide");
      f.change("claude.enabled");
      assert.equal(f.started.length, 4);
      fs.unlinkSync(f.heartbeat);
      await f.command("showFloatingWindow");
      assert.equal(f.running.size, 5);
      await f.command("hideFloatingWindow");
      assert.equal(f.running.size, 0);
    } finally { f.close(); }
  }
});

test("local control events synchronize other windows and the panel X without an idle poller", async () => {
  const f = fixture();
  const waitFor = async (count: number) => {
    for (let i = 0; i < 100 && f.running.size !== count; i++) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(f.running.size, count);
  };
  try {
    fs.writeFileSync(f.control, JSON.stringify({ id: "open", type: "show", requestedAt: Date.now() }));
    fs.writeFileSync(f.heartbeat, JSON.stringify({ pid: 42, visible: true, updatedAt: Date.now(), controlId: "open" }));
    await waitFor(5);
    fs.writeFileSync(f.control, JSON.stringify({ id: "close", type: "hide", requestedAt: Date.now() }));
    await waitFor(0);
    assert.equal(f.intervals.size, 0);
    assert.equal(f.spawns.length, 0);
  } finally { f.close(); }
});

test("joining a visible shared panel starts monitoring, and losing the helper stops it", () => {
  const f = fixture({ visible: true });
  try {
    assert.equal(f.running.size, 5);
    fs.unlinkSync(f.heartbeat);
    for (const tick of f.intervals) tick();
    assert.equal(f.running.size, 0);
    assert.equal(f.spawns.length, 0);
    assert.equal(f.intervals.size, 0);
  } finally { f.close(); }
});

test("platforms without the helper can explicitly start and stop from the status bar", async () => {
  const f = fixture({ platform: "linux" });
  try {
    assert.equal(f.running.size, 0);
    await f.command("startMonitoring");
    assert.deepEqual([...f.running].sort(), ["claude", "codex", "focus", "terminal"]);
    await f.command("stopMonitoring");
    assert.equal(f.running.size, 0);
    assert.equal(f.spawns.length, 0);
  } finally { f.close(); }
});
