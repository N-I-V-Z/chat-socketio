const router = require("express").Router();
const requireAccessToken = require("../middleware/requireAccessToken");
const requireTrustedOrigin = require("../middleware/requireTrustedOrigin");
const controller = require("../controller/friendshipController");

router.use(requireAccessToken);
router.get("/me", controller.me);
router.patch("/me/code", requireTrustedOrigin, controller.setCode);
router.get("/lookup", controller.lookup);
router.get("/invitations", controller.list);
router.get("/notifications", controller.notifications);
router.post(
  "/notifications/read",
  requireTrustedOrigin,
  controller.markNotificationsRead,
);
router.post("/invitations", requireTrustedOrigin, controller.send);
router.post(
  "/invitations/:invitationId/accept",
  requireTrustedOrigin,
  controller.accept,
);
router.post(
  "/invitations/:invitationId/reject",
  requireTrustedOrigin,
  controller.reject,
);
router.delete(
  "/invitations/:invitationId",
  requireTrustedOrigin,
  controller.cancel,
);
router.delete("/:friendshipId", requireTrustedOrigin, controller.unfriend);

module.exports = router;
