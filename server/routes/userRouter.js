const userController = require("../controller/userController");
const requireAccessToken = require("../middleware/requireAccessToken");
const router = require("express").Router();
const express = require("express");
const requireTrustedOrigin = require("../middleware/requireTrustedOrigin");
const apiRateLimiter = require("../middleware/apiRateLimiter");

router.use(apiRateLimiter);
router.use(requireAccessToken);

router.get("/", userController.listUsers);
router.get("/me", userController.getCurrentUser);
router.put(
  "/me/avatar",
  requireTrustedOrigin,
  express.raw({
    type: ["image/png", "image/jpeg", "image/webp"],
    limit: "5mb",
  }),
  userController.updateAvatar,
);
router.get("/:userId/avatar", userController.getAvatar);

module.exports = router;
