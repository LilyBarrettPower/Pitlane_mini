const jwt = require("jsonwebtoken");

const Attachment = require("../models/Attachment");
const SetUp = require("../models/SetUp");
const storage = require("../storage");

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_FILES_PER_UPLOAD = 10;
const LINK_LIFETIME = "1h";

// Work out the real file type from its first bytes rather than trusting the
// name or what the browser says. Only photos and PDFs are allowed - never
// anything a browser would run (HTML, SVG, ...), since files are shown inline.
function detectType(buffer) {
    const b = buffer;
    if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
    if (b.length >= 8 && b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
    if (b.length >= 12 && b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "image/webp";
    if (b.length >= 12 && b.toString("ascii", 4, 8) === "ftyp") {
        const brand = b.toString("ascii", 8, 12);
        if (["heic", "heix", "hevc", "hevx", "mif1", "msf1"].includes(brand)) return "image/heic";
    }
    if (b.length >= 5 && b.toString("ascii", 0, 5) === "%PDF-") return "application/pdf";
    return null;
}

function cleanFileName(name, contentType) {
    const base = String(name || "file")
        .replace(/[\\/]/g, "_")
        .replace(/[^\w.\- ()]/g, "")
        .trim()
        .slice(0, 150) || "file";
    if (/\.[a-z0-9]{2,5}$/i.test(base)) return base;
    const ext = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/heic": ".heic", "application/pdf": ".pdf" }[contentType];
    return base + (ext || "");
}

// A signed link to view one attachment, valid for an hour. Lets images and
// PDFs open in places that can't send the login header (image tags, a new tab).
function fileUrl(attachment) {
    const token = jwt.sign(
        { purpose: "attachment", attachmentId: String(attachment._id), organisationId: String(attachment.organisationId) },
        process.env.JWT_SECRET,
        { expiresIn: LINK_LIFETIME }
    );
    return `/attachments/${attachment._id}/file?token=${token}`;
}

function publicAttachment(attachment) {
    return {
        _id: attachment._id,
        fileName: attachment.fileName,
        contentType: attachment.contentType,
        size: attachment.size,
        createdAt: attachment.createdAt,
        uploadedBy: attachment.uploadedBy && attachment.uploadedBy.name !== undefined
            ? { name: attachment.uploadedBy.name, email: attachment.uploadedBy.email }
            : undefined,
        url: fileUrl(attachment),
    };
}

async function findSetup(req, setupId) {
    try {
        return await SetUp.findOne({ _id: setupId, organisationId: req.user.organisationId });
    } catch {
        return null; // bad id
    }
}

// Delete the stored file once nothing uses it
async function removeFileIfUnused(storageKey) {
    const stillUsed = await Attachment.exists({ storageKey });
    if (!stillUsed) await storage.remove(storageKey);
}

exports.MAX_FILE_BYTES = MAX_FILE_BYTES;
exports.MAX_FILES_PER_UPLOAD = MAX_FILES_PER_UPLOAD;

// GET - a setup's attachments (newest first)
exports.getSetupAttachments = async (req, res) => {
    try {
        const setup = await findSetup(req, req.params.setupId);
        if (!setup) return res.status(404).json({ message: "Setup not found" });

        const attachments = await Attachment.find({
            organisationId: req.user.organisationId,
            parentType: "setup",
            parentId: setup._id,
        })
            .sort({ createdAt: -1 })
            .populate("uploadedBy", "name email");

        res.json({ attachments: attachments.map(publicAttachment) });
    } catch (err) {
        console.error("getSetupAttachments error", err);
        res.status(500).json({ message: "Server error" });
    }
};

// POST (multipart, field "files") - add files to a setup
exports.uploadSetupAttachments = async (req, res) => {
    const files = req.files || [];

    try {
        const setup = await findSetup(req, req.params.setupId);
        if (!setup) return res.status(404).json({ message: "Setup not found" });

        if (files.length === 0) {
            return res.status(400).json({ message: "Choose at least one file" });
        }

        // Check every file before saving any of them
        const checked = [];
        for (const file of files) {
            const contentType = detectType(file.buffer);
            if (!contentType) {
                return res.status(400).json({
                    message: `"${file.originalname}" isn't a photo (JPG, PNG, WebP, HEIC) or PDF`,
                });
            }
            checked.push({ file, contentType });
        }

        const created = [];
        for (const { file, contentType } of checked) {
            const fileName = cleanFileName(file.originalname, contentType);
            const storageKey = await storage.save(file.buffer, { fileName, contentType });
            created.push(
                await Attachment.create({
                    organisationId: req.user.organisationId,
                    parentType: "setup",
                    parentId: setup._id,
                    fileName,
                    contentType,
                    size: file.size,
                    storageKey,
                    uploadedBy: req.user.userId,
                })
            );
        }

        await Attachment.populate(created, { path: "uploadedBy", select: "name email" });
        res.status(201).json({ attachments: created.map(publicAttachment) });
    } catch (err) {
        console.error("uploadSetupAttachments error", err);
        res.status(500).json({ message: "Server error" });
    }
};

// GET ?token= - the file itself (signed link from the list above, no login header)
exports.getAttachmentFile = async (req, res) => {
    try {
        let payload;
        try {
            payload = jwt.verify(String(req.query.token || ""), process.env.JWT_SECRET);
        } catch {
            return res.status(401).json({ message: "This link has expired - reopen the setup to get a new one" });
        }

        if (payload.purpose !== "attachment" || payload.attachmentId !== req.params.id) {
            return res.status(401).json({ message: "Invalid link" });
        }

        const attachment = await Attachment.findOne({
            _id: req.params.id,
            organisationId: payload.organisationId,
        });
        if (!attachment) return res.status(404).json({ message: "File not found" });

        res.set({
            "Content-Type": attachment.contentType,
            "Content-Length": attachment.size,
            "Content-Disposition": `inline; filename="${attachment.fileName.replace(/"/g, "")}"`,
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, max-age=3600",
        });

        storage
            .openStream(attachment.storageKey)
            .on("error", (err) => {
                console.error("Attachment stream error", err);
                if (!res.headersSent) res.status(404).json({ message: "File not found" });
                else res.end();
            })
            .pipe(res);
    } catch (err) {
        console.error("getAttachmentFile error", err);
        if (err.name === "CastError") return res.status(404).json({ message: "File not found" });
        res.status(500).json({ message: "Server error" });
    }
};

// DELETE - remove one attachment (the file goes once nothing else uses it)
exports.deleteAttachment = async (req, res) => {
    try {
        const attachment = await Attachment.findOneAndDelete({
            _id: req.params.id,
            organisationId: req.user.organisationId,
        });
        if (!attachment) return res.status(404).json({ message: "File not found" });

        await removeFileIfUnused(attachment.storageKey);
        res.json({ message: "File removed" });
    } catch (err) {
        console.error("deleteAttachment error", err);
        if (err.name === "CastError") return res.status(404).json({ message: "File not found" });
        res.status(500).json({ message: "Server error" });
    }
};

// Used when a setup is saved as a new version: the new setup gets its own
// copies of the attachment records, sharing the stored files. Deleting a file
// from one version doesn't affect the other.
exports.copySetupAttachments = async (organisationId, fromSetupId, toSetupId) => {
    const originals = await Attachment.find({ organisationId, parentType: "setup", parentId: fromSetupId });
    if (originals.length === 0) return;

    await Attachment.insertMany(
        originals.map((a) => ({
            organisationId,
            parentType: "setup",
            parentId: toSetupId,
            fileName: a.fileName,
            contentType: a.contentType,
            size: a.size,
            storageKey: a.storageKey,
            uploadedBy: a.uploadedBy,
            createdAt: a.createdAt,
        }))
    );
};
