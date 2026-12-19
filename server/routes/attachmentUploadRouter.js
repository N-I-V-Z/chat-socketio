const router = require("express").Router();
const requireAccessToken = require("../middleware/requireAccessToken");
const requireTrustedOrigin = require("../middleware/requireTrustedOrigin");
const controller = require("../controller/attachmentUploadController");
const apiRateLimiter = require("../middleware/apiRateLimiter");

router.use(apiRateLimiter);
router.use(requireAccessToken);
router.get("/:uploadId", controller.get);
router.put("/:uploadId/chunks", requireTrustedOrigin, controller.chunk);
router.post("/:uploadId/complete", requireTrustedOrigin, controller.complete);
router.delete("/:uploadId", requireTrustedOrigin, controller.cancel);

module.exports = router;
