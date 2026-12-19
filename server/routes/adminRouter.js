const router = require("express").Router();
const adminController = require("../controller/adminController");
const requireAccessToken = require("../middleware/requireAccessToken");
const requireAdmin = require("../middleware/requireAdmin");
const apiRateLimiter = require("../middleware/apiRateLimiter");

router.use(apiRateLimiter);
router.use(requireAccessToken, requireAdmin);
router.get("/users", adminController.getUsers);
router.get("/stats", adminController.getDashboardStats);
router.get("/logs/updates", adminController.getAuditLogUpdates);
router.get("/logs", adminController.getAuditLogs);
router.patch("/users/:userId/status", adminController.setUserStatus);

module.exports = router;
