const express = require("express");
const multer = require("multer");
const authMiddleware = require("../middleware/auth");
const { requirePermission } = require("../middleware/permissions");
const attachmentController = require("../controllers/attachmentController");

const router = express.Router();

// Files are held in memory just long enough to check and store them
const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: attachmentController.MAX_FILE_BYTES,
        files: attachmentController.MAX_FILES_PER_UPLOAD,
    },
});

function handleUpload(req, res, next) {
    upload.array("files", attachmentController.MAX_FILES_PER_UPLOAD)(req, res, (err) => {
        if (!err) return next();
        if (err.code === "LIMIT_FILE_SIZE") return res.status(400).json({ message: "Each file must be 10 MB or smaller" });
        if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE") {
            return res.status(400).json({ message: "Upload up to 10 files at a time" });
        }
        console.error("Upload error", err);
        res.status(400).json({ message: "Upload failed" });
    });
}

// Signed link, no login header (used by image previews and "open in new tab")
router.get("/:id/file", attachmentController.getAttachmentFile);

router.use(authMiddleware);

router.get("/setup/:setupId", attachmentController.getSetupAttachments);
// Permission is checked before the upload is read
router.post("/setup/:setupId", requirePermission("setups"), handleUpload, attachmentController.uploadSetupAttachments);
router.delete("/:id", requirePermission("manage"), attachmentController.deleteAttachment);

module.exports = router;
