const router = require("express").Router();
const conversationController = require("../controller/conversationController");
const requireAccessToken = require("../middleware/requireAccessToken");
const requireTrustedOrigin = require("../middleware/requireTrustedOrigin");
const attachmentController = require("../controller/attachmentController");
const attachmentUploadController = require("../controller/attachmentUploadController");

router.use(requireAccessToken);
router.put(
  "/direct/:otherUserId",
  conversationController.putDirectConversation,
);
router.get("/unread-summary", conversationController.getUnreadSummary);
router.get("/:conversationId/messages", conversationController.getMessages);
router.get(
  "/:conversationId/messages/search",
  conversationController.searchMessages,
);
router.get(
  "/:conversationId/attachment-uploads",
  attachmentUploadController.list,
);
router.post(
  "/:conversationId/attachment-uploads",
  requireTrustedOrigin,
  attachmentUploadController.create,
);
router.put(
  "/:conversationId/attachments",
  requireTrustedOrigin,
  attachmentController.upload,
);
router.post("/:conversationId/messages", conversationController.addMessage);
router.patch(
  "/:conversationId/messages/:messageId",
  requireTrustedOrigin,
  conversationController.editMessage,
);
router.delete(
  "/:conversationId/messages/:messageId",
  requireTrustedOrigin,
  conversationController.unsendMessage,
);
router.put(
  "/:conversationId/read-receipt",
  conversationController.updateConversationReadReceipt,
);

module.exports = router;
