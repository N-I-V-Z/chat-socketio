const router = require("express").Router();
const { z } = require("zod");
const controller = require("../controller/groupController");
const requireAccessToken = require("../middleware/requireAccessToken");
const requireTrustedOrigin = require("../middleware/requireTrustedOrigin");
const apiRateLimiter = require("../middleware/apiRateLimiter");
const validate = require("../middleware/validateRequest");
const chatSchema = require("../validation/chat");
const messageController = require("../controller/groupMessageController");

const id = z.coerce.number().int().positive().safe();
const groupIdParams = { params: z.object({ groupId: id }) };
const invitationIdParams = { params: z.object({ invitationId: id }) };
const createBody = {
  body: z
    .object({
      name: z.string().trim().min(1).max(80),
      inviteeIds: z
        .array(id)
        .min(1)
        .refine((ids) => new Set(ids).size === ids.length),
    })
    .strict(),
};

router.use(apiRateLimiter);
router.use(requireAccessToken);
const groupMessageParams = { params: z.object({ groupId: id }) };
router.get(
  "/:groupId/messages",
  validate({ params: groupMessageParams.params, query: chatSchema.cursor }),
  messageController.list,
);
router.get(
  "/:groupId/messages/search",
  validate({ params: groupMessageParams.params, query: chatSchema.search }),
  messageController.search,
);
router.post(
  "/:groupId/messages",
  requireTrustedOrigin,
  validate({
    params: groupMessageParams.params,
    body: chatSchema.conversationMessage,
  }),
  messageController.send,
);
router.put(
  "/:groupId/read-receipt",
  requireTrustedOrigin,
  validate({ params: groupMessageParams.params, body: chatSchema.receipt }),
  messageController.markRead,
);
router.get("/invitations", controller.listMine);
router.post(
  "/invitations/:invitationId/accept",
  requireTrustedOrigin,
  validate(invitationIdParams),
  controller.accept,
);
router.post(
  "/invitations/:invitationId/decline",
  requireTrustedOrigin,
  validate(invitationIdParams),
  controller.decline,
);
router.delete(
  "/invitations/:invitationId",
  requireTrustedOrigin,
  validate(invitationIdParams),
  controller.cancel,
);
router.get("/", controller.list);
router.post("/", requireTrustedOrigin, validate(createBody), controller.create);
router.get(
  "/:groupId/invitations",
  validate(groupIdParams),
  controller.listInvitations,
);
router.post(
  "/:groupId/invitations",
  requireTrustedOrigin,
  validate({
    params: z.object({ groupId: id }),
    body: z.object({ userId: id }).strict(),
  }),
  controller.invite,
);
router.delete(
  "/:groupId/members/:userId",
  requireTrustedOrigin,
  validate({ params: z.object({ groupId: id, userId: id }) }),
  controller.removeMember,
);
router.patch(
  "/:groupId/members/:userId/role",
  requireTrustedOrigin,
  validate({
    params: z.object({ groupId: id, userId: id }),
    body: z.object({ role: z.enum(["admin", "member"]) }).strict(),
  }),
  controller.setMemberRole,
);
router.put(
  "/:groupId/owner",
  requireTrustedOrigin,
  validate({
    params: z.object({ groupId: id }),
    body: z.object({ userId: id }).strict(),
  }),
  controller.transferOwner,
);
router.post(
  "/:groupId/leave",
  requireTrustedOrigin,
  validate(groupIdParams),
  controller.leave,
);
router.get("/:groupId", validate(groupIdParams), controller.get);

module.exports = router;
