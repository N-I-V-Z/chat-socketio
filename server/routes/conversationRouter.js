const router = require("express").Router();
const conversationController = require("../controller/conversationController");
const requireAccessToken = require("../middleware/requireAccessToken");
const requireTrustedOrigin = require("../middleware/requireTrustedOrigin");
const attachmentController = require("../controller/attachmentController");

router.use(requireAccessToken);
router.put(
  "/direct/:otherUserId",
  conversationController.putDirectConversation,
);
router.get("/unread-summary", conversationController.getUnreadSummary);
router.get("/:conversationId/messages", conversationController.getMessages);
router.put(
  "/:conversationId/attachments",
  requireTrustedOrigin,
  attachmentController.upload,
);
router.post("/:conversationId/messages", conversationController.addMessage);
router.put(
  "/:conversationId/read-receipt",
  conversationController.updateConversationReadReceipt,
);

module.exports = router;
