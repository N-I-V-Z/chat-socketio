const router = require("express").Router();
const controller = require("../controller/attachmentController");
const requireAccessToken = require("../middleware/requireAccessToken");
const requireTrustedOrigin = require("../middleware/requireTrustedOrigin");
const apiRateLimiter = require("../middleware/apiRateLimiter");

router.use(apiRateLimiter);
router.post("/:attachmentId/ticket", requireAccessToken, controller.ticket);
router.delete(
  "/:attachmentId",
  requireAccessToken,
  requireTrustedOrigin,
  controller.discard,
);
router.get("/:attachmentId/content", controller.content);
module.exports = router;
