const assert = require("node:assert/strict");
const test = require("node:test");
const adminController = require("../controller/adminController");
const adminService = require("../services/adminService");
const auditLogService = require("../services/auditLogService");

function createResponse() {
  return {
    body: null,
    statusCode: null,
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test("incremental audit polling validates the cursor and does not record view events", async () => {
  const originalGetUpdates = adminService.getAuditLogUpdates;
  const originalRecordEvent = auditLogService.recordEvent;
  const items = [{ eventId: 43, eventType: "message.sent" }];
  let query;
  let auditRecorded = false;
  adminService.getAuditLogUpdates = async (filters) => {
    query = filters;
    return { items };
  };
  auditLogService.recordEvent = async () => {
    auditRecorded = true;
  };
  const res = createResponse();

  try {
    await adminController.getAuditLogUpdates(
      { query: { afterEventId: "42" } },
      res,
    );

    assert.deepEqual(query, { afterEventId: 42 });
    assert.deepEqual(res.body.data, { items });
    assert.equal(auditRecorded, false);
  } finally {
    adminService.getAuditLogUpdates = originalGetUpdates;
    auditLogService.recordEvent = originalRecordEvent;
  }
});

test("background audit list reads skip the view event when explicitly requested", async () => {
  const originalGetLogs = adminService.getAuditLogs;
  const originalRecordEvent = auditLogService.recordEvent;
  let auditRecorded = false;
  adminService.getAuditLogs = async () => ({ items: [], total: 0 });
  auditLogService.recordEvent = async () => {
    auditRecorded = true;
  };
  const res = createResponse();

  try {
    await adminController.getAuditLogs(
      {
        query: {
          page: "1",
          pageSize: "25",
          recordView: "false",
        },
        auth: { userId: 7, userName: "admin" },
      },
      res,
    );

    assert.equal(auditRecorded, false);
    assert.equal(res.body.data.total, 0);
  } finally {
    adminService.getAuditLogs = originalGetLogs;
    auditLogService.recordEvent = originalRecordEvent;
  }
});
