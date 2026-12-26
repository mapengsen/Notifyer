# Notifyer

Language: <a href="https://github.com/mapengsen/Notifyer">English (default)</a> | <a href="https://github.com/mapengsen/Notifyer/blob/main/README.zh-CN.md">简体中文</a>

Notifyer provides Codex and Claude Code main-task notifications, terminal completion notifications, and a Windows desktop floating window summarizing conversations across VS Code windows.

When using AI coding tools such as Codex and Claude Code, have you ever run into this situation?

> You hand code generation to AI, run tests in the terminal, and wait tens of minutes for builds and deployments. You hesitate to step away because you might miss a completed task, a failed test, or an AI waiting for confirmation.

What really consumes time is often not coding itself, but repeatedly switching back to the terminal to check progress. This project is designed to solve that problem. It provides a VS Code extension that lets developers hand long-running tasks to the terminal and AI agents while working on something else; when a task finishes, desktop or VS Code notifications let you know promptly.

**GitHub**: [github.com/mapengsen/Notifyer](https://github.com/mapengsen/Notifyer)

**Plugin**: [marketplace.visualstudio.com/items?itemName=pengsen.codex-task-companion](https://marketplace.visualstudio.com/items?itemName=pengsen.codex-task-companion)

## Complete project download

The `main` branch contains the complete local Notifyer project: `src/`, `out/`, `resources/`, `scripts/`, `image/`, `.vscode/`, `node_modules/`, all historical installers in `vsix/`, and the root configuration and documentation files. Git's internal `.git/` directory is not project content.

[Download the complete project ZIP](https://github.com/mapengsen/Notifyer/archive/refs/heads/main.zip). For installation only, use the latest `.vsix` from [Releases](https://github.com/mapengsen/Notifyer/releases/latest). The included dependencies are a snapshot of this development environment; run `npm ci` to reinstall them for another environment. VSIX packaging exclusions remain in `.vscodeignore`.

## Features at a glance

| Feature | What Notifyer provides |
| --- | --- |
| Codex and Claude Code | Main-task completion reminders with child-agent filtering. |
| Terminal commands | Success/failure reminders; Python commands by default, with configurable command filtering. |
| Notification delivery | Desktop, VS Code, or both; optional unfocused-window-only delivery and VS Code fallback when desktop delivery fails. |
| Windows floating window | One shared view of running and unread conversations across VS Code windows in the same profile. Click Notifyer in the bottom-right VS Code status bar to start or stop monitoring. |
| Review workflow | Select the completed chat inside VS Code or click its card to open it; confirmed identity removes only that pending result. Window activation or another chat never clears it. Manual review and persistence remain available. |
| Appearance and controls | Sun/moon theme icons, night by default; bold project names lead each card, blue while running and yellow when unread. Gray provider/status text appears below the prompt, two font sizes smaller. Desktop notifications default off; resizing, pinning, dragging, collapse and hide persist. |
| Local and remote projects | Local UI monitoring with accessible WSL, Remote SSH and container sessions. The floating window appears on the local Windows desktop. |
| Reliability and diagnostics | Silent historical baseline, completion deduplication across windows, shared start and stop controls, test notification and diagnostic commands. |

## Getting started

1. Install or update **Notifyer** from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=pengsen.codex-task-companion). For a remote project, enable it in the local VS Code UI. Each window to be monitored needs this version enabled in the same profile.
2. After updating, run **Developer: Reload Window** in each open VS Code window. Older extension hosts keep scanning until reloaded.
3. **Click Notifyer in the bottom-right status bar to start monitoring.** On Windows this opens the floating window for all windows in the same VS Code profile. New windows join while it is open. Click Notifyer again or use **×** to stop session scans, read-state synchronization and terminal reminders across the profile. On other platforms the switch controls the current window.
4. Desktop reminders default to off. Use **桌面通知 关** or **Notifyer: Toggle Desktop Notifications** to enable them. Muting desktop alerts keeps the panel active.

| Command palette action | Purpose |
| --- | --- |
| `Notifyer: Start Session Monitoring` | Start monitoring and open the shared panel on Windows. |
| `Notifyer: Stop Session Monitoring` | Stop session monitoring and terminal reminders. |
| `Notifyer: Toggle Floating Window` | Toggle the Windows floating window and monitoring together. |
| `Notifyer: Show Floating Window` | Open or restore the shared Windows floating window. |
| `Notifyer: Hide Floating Window` | Close the floating window and stop monitoring. |
| `Notifyer: Toggle Desktop Notifications` | Toggle desktop reminders on any platform. Defaults to off; explicit choices persist. |
| `Notifyer: Test Desktop Notification` | Test the configured notification delivery; the desktop switch applies here too. |
| `Notifyer: Show Diagnostics` | Inspect session monitoring, notification delivery and helper health. |
| `Notifyer: Open Settings` | Configure notification channels, session directories and terminal filters. |

**All My Plugin Recommendations:**

1. **Notifyer Plugin**: [marketplace.visualstudio.com/items?itemName=pengsen.codex-task-companion](https://marketplace.visualstudio.com/items?itemName=pengsen.codex-task-companion)
2. **Agent Center**: [marketplace.visualstudio.com/items?itemName=pengsen.codex-claude-agent-status](https://marketplace.visualstudio.com/items?itemName=pengsen.codex-claude-agent-status)

## What can it do?

### 1. Monitor AI coding tasks (desktop notifications)

<img alt="AI coding task desktop notification" src="image/1/1786957667033.png" width="364" height="136">

Notifyer monitors the main-task status of AI agents such as Codex and Claude Code. When a task finishes, the extension sends a desktop notification. Child agents and background processes do not constantly interrupt you, keeping notifications useful.

In WSL, Remote SSH, and container windows, Codex monitoring covers both the connected environment and the local UI environment by default. This allows the same VS Code window to detect tasks written by either remote Codex or local Codex Desktop. Set `codexTaskCompanion.codex.sessionsRoot` only when you want to monitor one explicit directory.

Run **Notifyer: Open Settings** and search for **Session Lookback Days**. Set `codexTaskCompanion.claude.sessionLookbackDays` and `codexTaskCompanion.codex.sessionLookbackDays` independently. Both default to the last 24 hours. Choose 7 days, 30 days or all history (0) as needed. Existing explicit preferences take precedence.

While stopped, Notifyer keeps the controls and a local listener for the shared switch. Any outstanding read may finish, but its result is discarded. When started, Notifyer checks file modification times before reading contents. It skips expired timestamped messages during replay and retains essential session metadata. By default, earlier completions are silent. Where file events are supported, only changed logs are checked between once-per-minute discovery passes. Local appends read new bytes and any incomplete line. For remote logs, the VS Code file API still transfers each changed, in-range file in full, independently in each connected window. **Notifyer: Show Diagnostics** reports `monitoring` and each provider's `running`, `pollCount` and `bytesRead` for the current run.

Mounted remote homes such as `/data/home/user` are supported. Codex discovery uses the log's recent modification time, so continuing an older conversation still works even when its log remains in its original date directory. Inactive history is not downloaded, and resuming it does not resend old completion reminders. A Codex background server may remain alive after a turn completes; running cards follow observed conversation activity rather than the existence of a process.

### 2. Monitor terminal commands (desktop notifications)

<img alt="Terminal command desktop notification" src="image/1/1786957707385.png" width="370" height="153">

Notifyer monitors commands running in the terminal and sends a desktop notification when a command succeeds or fails. By default, only Python commands trigger notifications, including `python`, `python3`, `python3.12`, Windows `py`/`pythonw`, and full executable paths such as `/opt/conda/envs/.../bin/python`. Turn off `codexTaskCompanion.terminal.pythonOnly` to restore notifications for every command outside the ignored-command list.

When you click a desktop notification, Notifyer targets the exact VS Code window that produced it. Codex notifications preserve the current editor and layout; terminal notifications additionally reveal the originating terminal.

### 3. Windows floating session window

Click **全部已读** beside **置顶** to mark all currently listed completed/error results reviewed across windows, without switching conversations. Running tasks, unanswered questions and later completions remain. The button is disabled when no results await review.

A bold red **有新问题** badge beside the project name means Codex or Claude has a question awaiting your reply. Hover for the question and click the card to open the exact conversation. The badge clears when its matching question is answered or cancelled; viewing the conversation does not clear it. Async submission acknowledgement is not an answer, and unanswered async questions remain visible after the requesting turn completes. For Codex, a later human prompt that supersedes the earlier turn's questionnaire also removes the old badge, matching its native UI even without a numbered reply. Logged turn/exchange identifiers preserve same-turn steering and current questions; system messages and automatic continuations do not dismiss questions. History replay reconciles these transitions silently. Question cards sort first and stay visible during quiet waits. OS reminders for new questions respect the desktop-notification switch; the floating badge remains available when notifications are off.

Conversation titles omit attachment transport markers, such as pasted-content tags, image paths, dimensions and coordinate hints. Readable text is retained; image-only/file-only prompts show “图片消息”/“附件消息”. Existing cached titles are also cleaned for display, without modifying original messages or logs.

Use **A− / A+** in the header to decrease/increase text size immediately, one step per click (10–24 DIP). The default conversation text is now 14 DIP, up from 12; title text, bold project names, status text and counts adjust together; the gray status line stays two font sizes below the body. The selected size is saved across reopening and restarting. These controls are separate from the collapse button.

Running status requires activity observed after startup. A historical scan reconciles the final state silently; it does not turn old unfinished logs into active work. Claude API errors, interruption markers and truncated/terminal response stop reasons hide the running card until real activity resumes. When no explicit stop is logged, the quiet timeout remains a fallback; the 500-minute limit also remains in place. Prompt wording such as “resume after a cut-off” alone is not evidence that a task has stopped.

Claude local settings commands such as `/fast`, their transcript caveats and local output do not start model tasks or clear existing pending results. The panel also hides stale `/fast` control cards published by older extension hosts. Model-backed slash commands remain monitored.

Claude can end an intermediate reply while background agents or commands are still working. Notifyer tracks their launch/results and task notifications, and waits for all known background work plus the main assistant's final response before showing completion. Notifications delivered as user messages or queued attachments remain part of the original human task, preserving its title and total runtime; each completed human turn produces at most one completion reminder.

The default size is 280 × 440 DIP (approximately 420 × 660 pixels at 150% display scaling), with night colors. Each card starts with the bold project name at the body font size, blue while running and yellow when awaiting review. The one-line prompt follows, with gray provider/status text beneath it, two font sizes smaller. Running cards append elapsed whole minutes to the gray footer, for example `Claude · 运行中 · 已运行 23 分钟`. Timing starts with the current turn and refreshes without new log activity. Completed/error results append fixed total runtime, for example `Codex · 待查看 · 共运行 8 分钟`; whole minutes are measured from turn start to completion, excluding review waiting time and later bookkeeping. SSH host details and timestamps are hidden. Drag the header to move the panel and drag any edge or corner to resize it. Size, position and explicit theme choices save automatically and return when reopening the panel or restarting VS Code, including on a secondary monitor. Collapsing preserves the expanded size. If a display is disconnected or the header is no longer reachable, the panel returns to the nearest available display.

![Default night colors with sample data](image/floating-panel-night-preview.png)

Day colors (sample data):

![Windows floating session window in day colors](image/floating-panel-preview.png)

On Windows, one shared desktop window opens when you start monitoring. No extra desktop runtime is required. Opening another VS Code window preserves a panel you already opened manually. Install and enable this version of Notifyer in each VS Code window using the same VS Code profile. Remote SSH, WSL and container windows report sessions accessible to the local UI extension. The panel refreshes approximately every two seconds and shows each conversation's latest turn:

- **Running** with a continuously rotating indicator. Turns exceeding 500 minutes are hidden and excluded from the running count.
- **Completed / error, awaiting review** with a blue dot for results observed after the initial scan. Opening the specific conversation through its card clears that result after confirmed selection; window activation alone never clears it. The **✓** button remains available for manual review. Acknowledgements synchronize across windows and survive restarts.

Only conversations with at least one open, recently reporting VS Code window appear. Closing the project's last matching window hides its cards, question badges and pending count; another matching window keeps them visible. If a window exits without reporting its closure, its heartbeat expires after 15 seconds. Closing hides the result without marking it reviewed or deleting its questions; reopening the project can restore its pending state. The native panel enforces this rule even when an older extension host publishes cached rows.

The default window fits approximately three compact cards; resize it freely and scroll for additional conversations. Titles use one line with an ellipsis; hover to read the stored excerpt. Persistent connection/focus explanations and the redundant SSH environment label are omitted. Running, unread and unanswered-question conversations appear. The 500-minute cutoff applies to the current turn's running time; its later completion can still appear for review, and a new turn is timed separately. Marking a result reviewed immediately removes its card; baseline history is hidden. Disconnected, aborted or quiet conversations are kept as unconfirmed internally and excluded from the running list. Long tools and approval waits can be quiet too; this does not indicate failure.

Drag the header to move the panel. Click the sun/moon icon for day/night colors (night by default; daytime prompts remain black, project names retain their status color and the footer stays gray), **桌面通知 开 / 关** for shared desktop notifications (off by default), **置顶** to pin it, **− / +** to collapse/expand, and **×** to stop monitoring and close the panel. All preferences persist, including existing explicit notification choices. Muting desktop notifications preserves session tracking and unread results; explicitly configured VS Code notices remain enabled. **Click Notifyer in the bottom-right VS Code status bar to resume monitoring. Click again to stop.** Its eye icon and tooltip track the shared visibility state across VS Code windows. The existing **Notifyer: Show Floating Window** and **Notifyer: Hide Floating Window** commands remain available.

Click a card to return to its matching VS Code window and open the specific Codex/Claude conversation by session ID. Codex opens in its existing sidebar chat surface, without creating a conversation editor tab. A confirmed selection removes only that completed turn's pending card. Merely activating a window or another conversation never clears reminders. Navigation errors, unsupported selectors, mismatched environments and uncertain selection keep the reminder and manual checkmark available. Selecting the exact completed Codex/Claude tab directly inside VS Code now synchronizes review state too. Codex sidebar conversations synchronize through native per-conversation unread-to-read changes, with the observed completion turn and status retained. Claude editor selection is cross-checked against persisted session IDs and the current tab layout; provider-native per-session read changes also synchronize already-active editors and sidebar surfaces. Window focus or selection of another conversation never clears pending results in bulk. Unverifiable layouts or identities retain the reminder and checkmark. New turns/results arriving during navigation or verification remain unread. Selection synchronization only reads current VS Code/provider state, without changing those databases or session logs. Older VS Code runtimes without built-in readonly SQLite retain manual review for unverifiable Claude surfaces. If multiple windows match, choose the intended window first. Unknown workspace ownership and child agents remain excluded.

Set `codexTaskCompanion.floatingWindow.enabled` to `false` to stop panel collection and hide it. Configure `codexTaskCompanion.floatingWindow.quietAfterMinutes` to adjust the quiet timeout. Closing the panel pauses all automatic reminders. State and prompt title excerpts remain in local extension storage; this feature sends no additional data to external services.

Developer checks: `npm run test:unit`; on Windows, run `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/test-floating-panel.ps1` to validate native controls and generate a sample-data preview without opening a desktop window.

To open the floating window, click **Notifyer in the bottom-right status bar** of the connected VS Code window, or run **Notifyer: Show Floating Window**. After upgrading, run **Developer: Reload Window** once if the entry is missing. The panel appears on the local Windows desktop. If the helper exits unexpectedly, monitoring stops. Click Notifyer to start again. For startup failures, run **Notifyer: Show Diagnostics** and inspect `floatingWindow.helperHealthy`, `lastError`, `panelError`, `lastExit`, and **Output → Notifyer Floating Window**.

# If an issue occurs:

Make sure your Windows notifications are enabled and "Do Not Disturb" is turned off.

![1787558032299](image/README/1787558032299.png)

## Codex and Claude quota display

Starting with 0.3.0, quota display has moved to the independent **Agent Center** extension:

- Agent Center contains only the Codex/Claude quota status bar and no desktop notifications.
- It runs locally for normal workspaces and directly in the connected environment for Remote SSH, WSL, and containers.
- Remote credential reads and quota requests stay entirely on the remote server, with no hidden companion and no token transfer between extensions.

Agent Center: [marketplace.visualstudio.com/items?itemName=pengsen.codex-claude-agent-status](https://marketplace.visualstudio.com/items?itemName=pengsen.codex-claude-agent-status)

# Changelog

## December 26, 2026 (0.4.30)

1. Start monitoring manually. Closing the Windows panel stops session scans and automatic reminders across the profile.
2. Choose the last 24 hours (default), 7 days, 30 days or all history for Claude and Codex independently. Reduce directory scans and prevent old Claude completion alerts on resume.

## November 8, 2026 (0.4.29)

1. Hide cards and pending counts for projects whose last VS Code window has closed; retain projects with another open window and expire missing heartbeats after 15 seconds.
2. Keep unread/question state locally for reopening, and enforce visibility in the desktop panel even when older extension hosts publish cached rows.

## October 29, 2026 (0.4.28)

1. Fix historical Codex question badges remaining after a new human turn supersedes their questionnaire, including free-text continuation.
2. Reconcile history silently using turn/exchange identity; preserve current questions, same-turn steering, system messages, automatic continuations and review state.

## October 26, 2026 (0.4.27)

1. Fix premature Claude completion cards and reminders while background agents or commands are still pending.
2. Keep task notifications within the original user task, preserving its prompt and runtime, and deduplicate completion reminders per human turn.

## October 25, 2026 (0.4.26)

1. Keep the desktop floating window hidden on startup and automatic recovery while continuing background collection. Click the bottom-right Notifyer status bar entry to open it.
2. Preserve a shared panel already opened manually, ignore stale show requests and honor newer clicks during startup or re-enabling collection.

## October 25, 2026 (0.4.25)

1. Add fixed total runtime to completed/error results awaiting review, for example `Codex · 待查看 · 共运行 8 分钟`.
2. Stop timing at completion, excluding later bookkeeping, question replies and review waiting time; support older snapshots and restart timing for new turns.

## October 24, 2026 (0.4.24)

1. Add **全部已读** beside the pin control to review all current pending results across windows with one click. Running turns, unanswered questions and later completions remain intact; the button is disabled when no results await review.

## October 24, 2026 (0.4.23)

1. Add a bold red “有新问题” badge beside projects with unanswered Codex/Claude questions; click to open that conversation.
2. Clear each question only on its matching answer/cancellation. Async acceptance, turn completion and viewing a conversation do not dismiss unanswered async questions.
3. Keep question cards visible while waiting and prioritize them; OS question reminders follow the existing desktop-notification switch.

## October 24, 2026 (0.4.22)

1. Fix Claude local commands such as `/fast` being counted as running tasks. Respect local transcript markers and preserve genuine model tasks and existing unread results.
2. Hide cached local control cards from older hosts without excluding model-backed slash commands.

## October 23, 2026 (0.4.21)

1. Append elapsed whole minutes to running cards, such as `Claude · 运行中 · 已运行 23 分钟`; update at each turn's minute boundary even without new log activity.

## October 23, 2026 (0.4.20)

1. Open clicked Codex conversations in the existing sidebar by session ID, without creating an editor tab; preserve the originating-window URI callback.
2. Keep source validation and exact-result native read receipts. URL delivery alone does not mark a result reviewed.

## October 23, 2026 (0.4.19)

1. Synchronize Codex sidebar conversations through native per-conversation read changes, in addition to custom-editor selection.
2. Preserve exact pending turn/status validation, other conversations and unavailable or ambiguous state; add native read-state diagnostics.

## October 23, 2026 (0.4.18)

1. Recognize mounted remote homes for Codex and Claude; discover resumed Codex conversations by log modification time regardless of their original date directory.
2. Preserve silent history and process only appended activity when a previously inactive conversation resumes.

## October 23, 2026 (0.4.17)

1. Fix exact-conversation navigation across local and remote extension hosts: use globally registered provider selectors even when the local registry cannot see the remote provider.
2. Retain source and session-ID validation; include live selection and navigation phases in window diagnostics.

## October 23, 2026 (0.4.16)

1. Synchronize read state when a completed conversation is selected directly inside VS Code, including already-active Claude editors and native per-session read changes.
2. Validate exact session/turn identities, current tab layout and provider bindings; retain reminders for other chats, new results and ambiguous state.

## October 23, 2026 (0.4.15)

1. Lead cards with the bold project name, blue while running and yellow for unread results; move provider/status below the prompt in gray, two font sizes smaller.

## October 23, 2026 (0.4.14)

1. Open the clicked conversation by session ID and acknowledge only its completed turn after confirmed selection; preserve uncertain or failed navigation and other conversations.

## October 22, 2026 (0.4.13)

1. Clean pasted-content and attachment markers before title truncation, including cached native-panel titles; use readable labels for image-only/file-only prompts.
2. Add shared title-cleaning fixtures and multimodal parser regression coverage.

## October 22, 2026 (0.4.12)

1. Show only the project name below each conversation, hiding remote suffixes, runtime and timestamps.


## October 22, 2026 (0.4.11)

1. Increase the default conversation font from 12 to 14 DIP and add header **A− / A+** buttons for immediate font adjustments.
2. Save the chosen font size across restarts; keep titles and red details synchronized, enforce 10–24 DIP limits, and accommodate larger text when collapsed.

## October 22, 2026 (0.4.10)

1. Set the default size to 280 × 440 DIP and default theme to night; saved sizes, positions and explicit theme choices still persist.
2. Enlarge project names and runtime to the conversation title's font size and display them in red in both themes.

## October 22, 2026 (0.4.9)

1. Halve the default panel width to 205 DIP, arrange header controls compactly, and use one-line conversation titles with ellipses.
2. Remove persistent connection/focus explanation rows and redundant SSH environment labels; use a compact checkmark for marking reviewed.
3. Add resizing from every edge and corner, with persistent size and position across reopening, restarting and collapse/expand.

## October 22, 2026 (0.4.8)

1. Fix cached running states overriding actual historical completions; reconcile only each file's final state while preserving unread results.
2. Hide baseline-only history until live activity resumes, and recognize Claude API errors, interruptions and truncated responses.
3. Prevent late Codex errors from reviving aborted turns; retain the quiet timeout and 500-minute limit as fallbacks.

## October 22, 2026 (0.4.7)

1. Restore the last panel position on secondary and negative-origin monitors; recover onto the nearest display when the saved position is no longer reachable.
2. Validate position persistence and restoration through native checks.

## October 22, 2026 (0.4.6)

1. Keep the conversation list at a fixed height of approximately three cards, with scrolling for additional conversations.

## October 22, 2026 (0.4.5)

1. Hide running turns exceeding 500 minutes from both the list and running count; later unread completions remain available.
2. Add a continuously rotating indicator before running cards and a blue dot before unread result cards, in both themes.
3. Stop animation clocks when cards are hidden or removed.

## October 22, 2026 (0.4.4)

1. Added a bottom-right Notifyer status bar entry to show/hide the Windows floating window with one click.
2. Eye icons and tooltips reflect shared visibility, including title-bar hiding, rapid clicks and actions from other VS Code windows.
3. Added **Notifyer: Toggle Floating Window**; a missing helper is restarted when opening the panel.

## October 22, 2026 (0.4.3)

1. Replaced text theme labels with sun/moon icons and made daytime text pure black.
2. Desktop notifications now default to off, including missing or invalid preferences; explicit saved choices persist.
3. Added **Notifyer: Toggle Desktop Notifications** on all platforms, so reminders can be enabled without the Windows panel.

## October 22, 2026 (0.4.2)

This release includes the new cross-window desktop monitor introduced in 0.4.0 and the helper recovery fixes from 0.4.1, alongside the following controls and review improvements.

1. Added persistent day/night themes (day by default) and a desktop notification toggle shared across windows.
2. Removed the subtitle and limited the list to running and unread conversations; reviewing a result immediately removes it.
3. Made entire cards activate matching windows, with a chooser for ambiguous matches; removed the separate return button.

## October 22, 2026 (0.4.1)

1. Added floating-helper startup logs, heartbeats and automatic recovery with backoff. Manually hidden windows stay hidden.
2. Fixed Windows snapshot-read sharing so transient replacement failures no longer prevent UI launch.

## October 22, 2026 (0.4.0)

1. Added a shared Windows desktop floating window showing the latest Codex / Claude turns across VS Code windows.
2. Added pinning, dragging, collapsing, hiding/reopening, matching-window activation, and persistent shared review acknowledgements.
3. Added disconnected/quiet status handling and a silent historical baseline for unread results.

## September 15, 2026 (0.3.6)

1. Initial Codex and Claude session scans now establish a strictly silent baseline by default, preventing old completions from being replayed when local and remote clocks differ.
2. Completion events are now claimed atomically in shared extension storage, so opening multiple VS Code windows produces only one notification for the same task.
3. Session files discovered after the initial baseline remain eligible for normal new-task notifications.

## August 24, 2026 (0.3.5)

1. Codex monitoring now watches both local and connected WSL, Remote SSH, or container session directories by default, preventing local Codex Desktop completions from being missed in remote VS Code windows.
2. Windows drive paths and equivalent WSL `/mnt/<drive>` paths now match the same workspace.
3. Notifyer diagnostics now show all monitored Codex session roots and the latest completion-event outcome.

## August 24, 2026 (0.3.4)

1. Updated current README references and plugin recommendations to use the new Agent Center display name while retaining the existing Marketplace extension ID.

## August 24, 2026 (0.3.3)

1. Fixed premature notifications during multi-agent Codex tasks by preserving subagent identity when inherited parent-session metadata appears later in the same JSONL file.
2. Codex session identity now resets correctly when a tracked JSONL file is truncated and rebuilt.

## August 20, 2026 (0.3.2)

1. Fixed desktop notification clicks that failed to restore the originating VS Code window on Windows by recognizing more activation values and adding native focus fallbacks and retries.
2. Notifyer diagnostics now include the latest notification callback and window-focus result.

## August 19, 2026 (0.3.1)

1. Added “All My Plugin Recommendations” to both READMEs and updated the Agent Status Marketplace link.

## August 19, 2026 (0.3.0)

1. Notifyer now focuses on local Codex, Claude, and terminal notifications.
2. Codex and Claude quota display moved to the independent Agent Status extension; the hidden Workspace Companion design was removed.

## August 19, 2026 (0.2.21)

1. Codex and Claude quota items now display an animated refresh indicator while a startup, scheduled, or manual refresh request is running.

## August 19, 2026 (0.2.20)

1. Codex and Claude quotas now refresh immediately at startup, retry every 30 seconds for 3 minutes, and then return to the regular 10-minute default interval.

## August 19, 2026 (0.2.19)

1. Hovering over the Codex or Claude quota item now explains the meaning of the displayed percentage and reset timestamp, identifies the represented quota window, and retains the full per-window details below.

## August 19, 2026 (0.2.18)

1. Codex and Claude quota status items now show the full local reset date and time, for example `5% left | 8-20 11:24` or `5% used | 8-20 11:24`.

## August 19, 2026 (0.2.17)

1. Terminal desktop notifications now monitor only Python commands by default, including full Python executable paths inside Conda environments. The previous behavior can be restored by turning off Python-only mode in settings.
2. Codex and Claude quota status items now use a compact single-line format such as `5% left | 8-20 reset` or `5% used | 8-20 reset`, with reset dates shown as the local month and day.
3. Codex and Claude quota credentials are now isolated by the current VS Code environment. Local Windows, WSL, Remote SSH, and containers use only their own login files, with no cross-environment fallback or other-user directory scanning.

## August 18, 2026 (0.2.16)

1. Clicking a Codex desktop notification now only restores the originating VS Code window and no longer opens a Codex conversation tab automatically.

## August 18, 2026

1. Fixed an issue where clicking a notification with multiple VS Code windows open would only activate the last-used window.
2. Terminal notifications now restore the originating terminal in the correct VS Code window.

## August 18, 2026, 10:10:55

1. Added desktop notifications for all terminal commands except common Linux commands such as `ls`, `ll`, and `pwd`.
2. Clicking a desktop notification now prioritizes the VS Code window that generated it; terminal notifications additionally reveal the corresponding terminal.
