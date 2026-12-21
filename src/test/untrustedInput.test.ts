import assert from "node:assert/strict";
import test from "node:test";
import { ClaudeTasks } from "../claudeTasks";
import { normalizeTimestamp, plainNotificationText } from "../core";
import { cleanSessionTitle } from "../displayTitle";
import { SessionQuestions } from "../sessionQuestions";

test("Markdown links in log contents are shown as text in VS Code notifications", () => {
  assert.equal(plainNotificationText("Done. [Open](https://example.com)"), "Done. [Open] (https://example.com)");
  assert.equal(plainNotificationText("Fixed items[0] (two files)"), "Fixed items[0] (two files)");
});

test("long whitespace and repeated markers in logs do not stall the extension host", () => {
  const blank = " ".repeat(50_000);
  const started = performance.now();
  new ClaudeTasks().consume({ type: "user", message: { content: `<task-notification><status>${blank}<x></task-notification>` } });
  const tasks = new ClaudeTasks();
  tasks.consume({ type: "assistant", message: { content: [{ type: "tool_use", id: "a", name: "TaskOutput", input: {} }] } });
  tasks.consume({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "a", content: `<status>${blank}<x>` }] } });
  new SessionQuestions().consumeReplyText(`<send_user_message_question_reply>${blank}`);
  cleanSessionTitle("\n".repeat(500_000) + "x");
  cleanSessionTitle("[File:".repeat(100_000));
  assert.ok(performance.now() - started < 3000);
});

test("an out-of-range timestamp is ignored instead of aborting the rest of a log", () => {
  assert.equal(normalizeTimestamp(1e300), undefined);
  assert.equal(normalizeTimestamp(1_800_000_000), "2027-01-15T08:00:00.000Z");
});
