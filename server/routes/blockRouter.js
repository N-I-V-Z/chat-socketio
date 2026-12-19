const router = require("express").Router();
const controller = require("../controller/blockController");
const requireAccessToken = require("../middleware/requireAccessToken");
const requireTrustedOrigin = require("../middleware/requireTrustedOrigin");
const apiRateLimiter = require("../middleware/apiRateLimiter");

router.use(apiRateLimiter);
router.use(requireAccessToken);
router.get("/", controller.list);
router.post("/", requireTrustedOrigin, controller.block);
router.delete("/:userId", requireTrustedOrigin, controller.unblock);

module.exports = router;
