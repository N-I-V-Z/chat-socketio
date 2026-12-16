const assert = require("node:assert/strict");
const test = require("node:test");

test("message service keeps its public interface while responsibilities are isolated", () => {
  const service = require("../services/messageService");
  const history = require("../services/messageHistoryService");
  const write = require("../services/messageWriteService");
  const mutation = require("../services/messageMutationService");
  const view = require("../services/messageView");

  for (const name of [
    "addMessage", "addMessageToConversation", "getAllMessageOfRoom",
    "getMessagePage", "getMessagePageAfter", "searchMessages",
    "editMessage", "unsendMessage",
  ]) assert.equal(typeof service[name], "function", name);
  assert.equal(service.MESSAGE_PAGE_SIZE, 30);
  for (const name of ["getMessagePage", "getMessagePageAfter", "searchMessages"])
    assert.equal(typeof history[name], "function", name);
  for (const name of ["addMessage", "addMessageToConversation"])
    assert.equal(typeof write[name], "function", name);
  for (const name of ["editMessage", "unsendMessage"])
    assert.equal(typeof mutation[name], "function", name);
  for (const name of ["toPlainMessage", "withReplySummary"])
    assert.equal(typeof view[name], "function", name);
});
