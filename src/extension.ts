import * as vscode from "vscode";
import { ClaudeSessionMonitor } from "./claudeSessionMonitor";
import { CodexSessionMonitor } from "./sessionMonitor";
import { getNotificationDiagnostics, initializeNotifications, notifyDesktop, watchNotificationWindow } from "./notify";
import { TerminalMonitor } from "./terminalMonitor";
import { FloatingPanel } from "./floatingPanel";

export function activate(context: vscode.ExtensionContext): void {
  initializeNotifications(context);
  const sessionMonitor = new CodexSessionMonitor((...args) => floatingPanel.accept(...args));
  const claudeSessionMonitor = new ClaudeSessionMonitor((...args) => floatingPanel.accept(...args));
  let terminalMonitor: TerminalMonitor | undefined;
  let notificationWindow: vscode.Disposable | undefined;
  const floatingPanel: FloatingPanel = new FloatingPanel(context, (active) => {
    if (active) {
      notificationWindow = watchNotificationWindow(context);
      terminalMonitor = new TerminalMonitor();
      void sessionMonitor.start();
      void claudeSessionMonitor.start();
    } else {
      sessionMonitor.stop();
      claudeSessionMonitor.stop();
      terminalMonitor?.dispose();
      terminalMonitor = undefined;
      notificationWindow?.dispose();
      notificationWindow = undefined;
    }
  });
  const diagnostics = vscode.window.createOutputChannel("Notifyer");

  context.subscriptions.push(
    floatingPanel,
    sessionMonitor,
    claudeSessionMonitor,
    diagnostics,
    vscode.commands.registerCommand("codexTaskCompanion.openSettings", () =>
      vscode.commands.executeCommand("workbench.action.openSettings", "codexTaskCompanion"),
    ),
    vscode.commands.registerCommand("codexTaskCompanion.testNotification", () =>
      notifyDesktop("Notifyer", "桌面通知链路正常。"),
    ),
    vscode.commands.registerCommand("codexTaskCompanion.showDiagnostics", () => {
      diagnostics.clear();
      diagnostics.appendLine("Notifyer diagnostics");
      diagnostics.appendLine(JSON.stringify({
        session: sessionMonitor.getDiagnostics(),
        claudeSession: claudeSessionMonitor.getDiagnostics(),
        monitoring: floatingPanel.monitoring,
        terminal: terminalMonitor?.getDiagnostics() ?? { enabled: false },
        notifications: getNotificationDiagnostics(),
        floatingWindow: floatingPanel.getDiagnostics(),
        remoteName: vscode.env.remoteName ?? "",
      }, null, 2));
      diagnostics.show(true);
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!floatingPanel.monitoring) return;
      if (event.affectsConfiguration("codexTaskCompanion.codex.sessionPollMs") ||
          event.affectsConfiguration("codexTaskCompanion.codex.sessionLookbackDays") ||
          event.affectsConfiguration("codexTaskCompanion.codex.sessionsRoot") ||
          event.affectsConfiguration("codexTaskCompanion.codex.enabled") ||
          event.affectsConfiguration("codexTaskCompanion.codex.notifyInitialScan")) {
        void sessionMonitor.start();
      }
      if (event.affectsConfiguration("codexTaskCompanion.claude.sessionPollMs") ||
          event.affectsConfiguration("codexTaskCompanion.claude.sessionLookbackDays") ||
          event.affectsConfiguration("codexTaskCompanion.claude.projectsRoot") ||
          event.affectsConfiguration("codexTaskCompanion.claude.enabled") ||
          event.affectsConfiguration("codexTaskCompanion.claude.notifyInitialScan")) {
        void claudeSessionMonitor.start();
      }
    }),
  );
}

export function deactivate(): void {
  // VS Code disposes subscriptions registered by activate().
}
