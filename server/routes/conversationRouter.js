const router = require("express").Router();
const conversationController = require("../controller/conversationController");
const requireAccessToken = require("../middleware/requireAccessToken");
const requireTrustedOrigin = require("../middleware/requireTrustedOrigin");
const attachmentController = require("../controller/attachmentController");
const attachmentUploadController = require("../controller/attachmentUploadController");
const validate = require("../middleware/validateRequest");
const schema = require("../validation/chat");
const preferenceController = require("../controller/conversationPreferenceController");
const apiRateLimiter = require("../middleware/apiRateLimiter");
const codes = {
  conversationId: "INVALID_CONVERSATION_ID",
  otherUserId: "INVALID_USER_ID",
  messageId: "INVALID_MESSAGE_ID",
  beforeMessageId: "INVALID_MESSAGE_CURSOR",
  afterMessageId: "INVALID_MESSAGE_CURSOR",
  q: "INVALID_SEARCH_QUERY",
  message: "INVALID_MESSAGE",
  attachmentIds: "INVALID_ATTACHMENTS",
  clientMessageId: "INVALID_ATTACHMENTS",
  replyToMessageId: "INVALID_REPLY_TARGET",
  upToMessageId: "INVALID_MESSAGE_CURSOR",
  query: "INVALID_MESSAGE_CURSOR",
  body: "INVALID_MESSAGE",
};

router.use(apiRateLimiter);
router.use(requireAccessToken);
router.put(
  "/direct/:otherUserId",
  validate({ params: schema.otherUser }, codes),
  conversationController.putDirectConversation,
);
router.get("/unread-summary", conversationController.getUnreadSummary);
router.get(
  "/:conversationId/messages",
  validate({ params: schema.conversation, query: schema.cursor }, codes),
  conversationController.getMessages,
);
router.get(
  "/:conversationId/messages/search",
  validate({ params: schema.conversation, query: schema.search }, codes),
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
router.post(
  "/:conversationId/messages",
  validate(
    { params: schema.conversation, body: schema.conversationMessage },
    codes,
  ),
  conversationController.addMessage,
);
router.patch(
  "/:conversationId/messages/:messageId",
  requireTrustedOrigin,
  validate({ params: schema.mutation, body: schema.edit }, codes),
  conversationController.editMessage,
);
router.delete(
  "/:conversationId/messages/:messageId",
  requireTrustedOrigin,
  validate({ params: schema.mutation }, codes),
  conversationController.unsendMessage,
);
router.put(
  "/:conversationId/read-receipt",
  validate({ params: schema.conversation, body: schema.receipt }, codes),
  conversationController.updateConversationReadReceipt,
);
router.get("/:conversationId/preferences", preferenceController.get);
router.post(
  "/:conversationId/preferences",
  requireTrustedOrigin,
  preferenceController.set,
);

module.exports = router;
