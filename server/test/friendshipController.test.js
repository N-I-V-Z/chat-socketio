const assert = require("node:assert/strict");
const test = require("node:test");
const friendships = require("../services/friendshipService");
const { defaultPushNotifier } = require("../services/pushNotificationService");
const controller = require("../controller/friendshipController");

test("unfriending refreshes both users without sending a push notification", async () => {
  const originalUnfriend = friendships.unfriend;
  const originalNotify = defaultPushNotifier.notifyFriendship;
  const notifiedRooms = [];
  let pushed = false;
  try {
    friendships.unfriend = async (userId, friendshipId) => {
      assert.equal(userId, 7);
      assert.equal(friendshipId, "12");
      return { friendshipId: 12, otherUserId: 9 };
    };
    defaultPushNotifier.notifyFriendship = async () => {
      pushed = true;
    };
    const req = {
      auth: { userId: 7 },
      params: { friendshipId: "12" },
      app: {
        get: () => ({
          to: (room) => ({
            emit: (event) => notifiedRooms.push([room, event]),
          }),
        }),
      },
    };
    const res = {
      status() {
        return this;
      },
      json(value) {
        this.body = value;
        return this;
      },
    };
    await controller.unfriend(req, res, (error) => {
      throw error;
    });
    assert.equal(pushed, false);
    assert.deepEqual(notifiedRooms, [
      ["user:7", "friendshipChanged"],
      ["user:9", "friendshipChanged"],
    ]);
    assert.deepEqual(res.body.data, { friendshipId: 12, otherUserId: 9 });
  } finally {
    friendships.unfriend = originalUnfriend;
    defaultPushNotifier.notifyFriendship = originalNotify;
  }
});
