const router = require("express").Router();
const { z } = require("zod");
const controller = require("../controller/groupController");
const requireAccessToken = require("../middleware/requireAccessToken");
const requireTrustedOrigin = require("../middleware/requireTrustedOrigin");
const validate = require("../middleware/validateRequest");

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

router.use(requireAccessToken);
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
