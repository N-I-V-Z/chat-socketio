const assert = require("node:assert/strict");
const test = require("node:test");
const db = require("../models");
const friendshipService = require("../services/friendshipService");

test("acceptedFriendIds queries both sides of accepted friendship only", async () => {
  const original = db.Friendship.findAll;
  db.Friendship.findAll = async (options) => {
    assert.equal(options.where.status, "accepted");
    assert.deepEqual(options.attributes, ["lowerUserId", "higherUserId"]);
    return [
      { lowerUserId: 7, higherUserId: 9 },
      { lowerUserId: 4, higherUserId: 7 },
    ];
  };
  try {
    assert.deepEqual(await friendshipService.acceptedFriendIds(7), [9, 4]);
  } finally {
    db.Friendship.findAll = original;
  }
});

test("presence fanout targets friends and own tabs without global broadcast", async () => {
  const original = friendshipService.acceptedFriendIds;
  friendshipService.acceptedFriendIds = async () => [9, 4, 9, 7];
  const rooms = [];
  const io = {
    to(room) {
      return {
        emit(event, payload) {
          rooms.push({ room, event, payload });
        },
      };
    },
    emit() {
      assert.fail("presence must not broadcast globally");
    },
  };
  try {
    const { emitPresence } = require("../services/presenceFanout");
    await emitPresence(io, 7, true);
    assert.deepEqual(rooms, [
      {
        room: "user:7",
        event: "presenceChanged",
        payload: { userId: 7, isOnline: true },
      },
      {
        room: "user:9",
        event: "presenceChanged",
        payload: { userId: 7, isOnline: true },
      },
      {
        room: "user:4",
        event: "presenceChanged",
        payload: { userId: 7, isOnline: true },
      },
    ]);
  } finally {
    friendshipService.acceptedFriendIds = original;
  }
});
