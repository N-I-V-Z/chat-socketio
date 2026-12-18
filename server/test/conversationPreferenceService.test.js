const assert = require("node:assert/strict");
const test = require("node:test");
const db = require("../models");
const preferences = require("../services/conversationPreferenceService");

test("only a participant can update their own mute and archive preferences", async () => {
  const originals = {
    findParticipant: db.ConversationParticipant.findOne,
    findOrCreate: db.ConversationPreference.findOrCreate,
    transaction: db.sequelize.transaction,
  };
  try {
    db.ConversationParticipant.findOne = async () => null;
    await assert.rejects(preferences.setPreference(7, 55, { muted: true }), {
      code: "CONVERSATION_NOT_FOUND",
    });
    db.ConversationParticipant.findOne = async ({ where }) => {
      assert.deepEqual(where, { userId: 7, conversationId: 55 });
      return { userId: 7 };
    };
    db.sequelize.transaction = async (callback) => callback({ id: "tx" });
    db.ConversationPreference.findOrCreate = async ({ where, transaction }) => {
      assert.deepEqual(where, { userId: 7, conversationId: 55 });
      assert.equal(transaction.id, "tx");
      return [
        {
          muted: false,
          archived: false,
          async update(values) {
            Object.assign(this, values);
          },
        },
      ];
    };
    assert.deepEqual(await preferences.setPreference(7, 55, { muted: true }), {
      muted: true,
      archived: false,
    });
  } finally {
    db.ConversationParticipant.findOne = originals.findParticipant;
    db.ConversationPreference.findOrCreate = originals.findOrCreate;
    db.sequelize.transaction = originals.transaction;
  }
});

test("an incoming message clears archive for its recipient only", async () => {
  const original = db.ConversationPreference.update;
  const transaction = { id: "send-tx" };
  try {
    db.ConversationPreference.update = async (values, options) => {
      assert.deepEqual(values, { archived: false });
      assert.deepEqual(options.where, {
        userId: 9,
        conversationId: 55,
        archived: true,
      });
      assert.equal(options.transaction, transaction);
      return [1];
    };
    await preferences.clearArchiveForIncoming(9, 55, transaction);
  } finally {
    db.ConversationPreference.update = original;
  }
});

test("preference migration uses a unique user/conversation pair", async () => {
  const migration = require("../migrations/20261216000002-add-conversation-preferences");
  const actions = [];
  await migration.up({
    createTable: async (...args) => actions.push(args),
    addIndex: async () => {},
  });
  const [name, columns] = actions[0];
  assert.equal(name, "ConversationPreferences");
  assert.equal(columns.userId.primaryKey, true);
  assert.equal(columns.conversationId.primaryKey, true);
});
