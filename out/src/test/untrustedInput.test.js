"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const node_test_1 = __importDefault(require("node:test"));
const claudeTasks_1 = require("../claudeTasks");
const core_1 = require("../core");
const displayTitle_1 = require("../displayTitle");
const sessionQuestions_1 = require("../sessionQuestions");
(0, node_test_1.default)("Markdown links in log contents are shown as text in VS Code notifications", () => {
    strict_1.default.equal((0, core_1.plainNotificationText)("Done. [Open](https://example.com)"), "Done. [Open] (https://example.com)");
    strict_1.default.equal((0, core_1.plainNotificationText)("Fixed items[0] (two files)"), "Fixed items[0] (two files)");
});
(0, node_test_1.default)("long whitespace and repeated markers in logs do not stall the extension host", () => {
    const blank = " ".repeat(50_000);
    const started = performance.now();
    new claudeTasks_1.ClaudeTasks().consume({ type: "user", message: { content: `<task-notification><status>${blank}<x></task-notification>` } });
    const tasks = new claudeTasks_1.ClaudeTasks();
    tasks.consume({ type: "assistant", message: { content: [{ type: "tool_use", id: "a", name: "TaskOutput", input: {} }] } });
    tasks.consume({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "a", content: `<status>${blank}<x>` }] } });
    new sessionQuestions_1.SessionQuestions().consumeReplyText(`<send_user_message_question_reply>${blank}`);
    (0, displayTitle_1.cleanSessionTitle)("\n".repeat(500_000) + "x");
    (0, displayTitle_1.cleanSessionTitle)("[File:".repeat(100_000));
    strict_1.default.ok(performance.now() - started < 3000);
});
(0, node_test_1.default)("an out-of-range timestamp is ignored instead of aborting the rest of a log", () => {
    strict_1.default.equal((0, core_1.normalizeTimestamp)(1e300), undefined);
    strict_1.default.equal((0, core_1.normalizeTimestamp)(1_800_000_000), "2027-01-15T08:00:00.000Z");
});
