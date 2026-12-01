const express = require("express");
const authMiddleware = require("../middleware/auth");
const { requirePermission } = require("../middleware/permissions");
const checklistTemplateController = require("../controllers/checklistTemplateController");

const router = express.Router();

router.use(authMiddleware);

// Built-in library (must come before "/:id")
router.get("/library", checklistTemplateController.getChecklistLibrary);
router.post("/from-library", requirePermission("manage"), checklistTemplateController.addChecklistFromLibrary);

router.post("/", requirePermission("manage"), checklistTemplateController.createChecklistTemplate);
router.get("/", checklistTemplateController.getChecklistTemplates);
router.get("/:id", checklistTemplateController.getChecklistTemplateById);
router.patch("/:id", requirePermission("manage"), checklistTemplateController.updateChecklistTemplate);
router.post("/:id/duplicate", requirePermission("manage"), checklistTemplateController.duplicateChecklistTemplate);
router.delete("/:id", requirePermission("manage"), checklistTemplateController.archiveChecklistTemplate);
router.patch("/:id/unarchive", requirePermission("manage"), checklistTemplateController.unarchiveChecklistTemplate);

module.exports = router;
