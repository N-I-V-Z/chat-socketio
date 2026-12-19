const router = require("express").Router();
const requireAccessToken = require("../middleware/requireAccessToken");
const requireTrustedOrigin = require("../middleware/requireTrustedOrigin");
const apiRateLimiter = require("../middleware/apiRateLimiter");
const controller = require("../controller/notificationController");
const validate = require("../middleware/validateRequest");
const { notificationQuery } = require("../validation/chat");

router.use(apiRateLimiter);
router.use(requireAccessToken);
router.get("/unread-count", controller.unreadCount);
router.get(
  "/",
  validate(
    { query: notificationQuery },
    { beforeId: "INVALID_NOTIFICATION_CURSOR" },
  ),
  controller.list,
);
router.post("/read", requireTrustedOrigin, controller.markFriendRead);

module.exports = router;
