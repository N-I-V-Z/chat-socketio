const messageController = require("../controller/messageController");
const requireAccessToken = require("../middleware/requireAccessToken");
const router = require("express").Router();
const validate = require("../middleware/validateRequest");
const schema = require("../validation/chat");
const apiRateLimiter = require("../middleware/apiRateLimiter");

router.use(apiRateLimiter);
router.use(requireAccessToken);

router.get("/", messageController.listMessages);
router.post(
  "/",
  validate(
    { body: schema.legacyMessage },
    {
      receiverId: "INVALID_RECEIVER",
      message: "INVALID_MESSAGE",
      body: "INVALID_MESSAGE",
    },
  ),
  messageController.createMessage,
);

module.exports = router;
