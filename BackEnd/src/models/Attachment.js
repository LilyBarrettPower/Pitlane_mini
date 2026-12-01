const mongoose = require("mongoose");

// A file (photo, PDF) attached to something. Only setups for now, but
// parentType lets other things (runs, vehicles, ...) have attachments later.
//
// The file itself lives in storage (see src/storage) under storageKey.
// Several attachments can share one stored file - e.g. when a setup is saved
// as a new version, its attachments are copied without copying the file.
// The file is only deleted when no attachment uses it any more.
const AttachmentSchema = new mongoose.Schema(
    {
        organisationId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Organisation",
            required: true,
        },
        parentType: { type: String, enum: ["setup"], required: true },
        parentId: { type: mongoose.Schema.Types.ObjectId, required: true },
        fileName: { type: String, required: true, trim: true, maxlength: 200 },
        contentType: { type: String, required: true },
        size: { type: Number, required: true },
        storageKey: { type: String, required: true },
        uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    },
    { timestamps: true }
);

AttachmentSchema.index({ organisationId: 1, parentType: 1, parentId: 1 });
AttachmentSchema.index({ storageKey: 1 });

module.exports = mongoose.model("Attachment", AttachmentSchema);
