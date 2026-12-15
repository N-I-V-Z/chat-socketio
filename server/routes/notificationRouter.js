const router = require("express").Router();
const requireAccessToken = require("../middleware/requireAccessToken");
const requireTrustedOrigin = require("../middleware/requireTrustedOrigin");
const controller = require("../controller/notificationController");

router.use(requireAccessToken);
router.get("/", controller.list);
router.post("/read", requireTrustedOrigin, controller.markFriendRead);

module.exports = router;
