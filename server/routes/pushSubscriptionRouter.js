const router = require("express").Router();
const requireAccessToken = require("../middleware/requireAccessToken");
const requireTrustedOrigin = require("../middleware/requireTrustedOrigin");
const apiRateLimiter = require("../middleware/apiRateLimiter");
const controller = require("../controller/pushSubscriptionController");

router.use(apiRateLimiter);
router.use(requireAccessToken);
router.get("/config", controller.config);
router.post("/current", requireTrustedOrigin, controller.current);
router.post("/", requireTrustedOrigin, controller.register);
router.delete("/", requireTrustedOrigin, controller.revoke);
module.exports = router;
