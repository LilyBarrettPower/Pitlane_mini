// Stores files in MongoDB itself using GridFS (the "attachments.files" and
// "attachments.chunks" collections). No extra service needed, but it counts
// towards the database size limit - fine to start with, see ./index.js for
// moving to a cloud service.

const mongoose = require("mongoose");
const { Readable } = require("stream");

const BUCKET_NAME = "attachments";

function bucket() {
    return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: BUCKET_NAME });
}

exports.save = (buffer, { fileName, contentType }) =>
    new Promise((resolve, reject) => {
        const upload = bucket().openUploadStream(fileName, { metadata: { contentType } });
        Readable.from(buffer)
            .pipe(upload)
            .on("error", reject)
            .on("finish", () => resolve(String(upload.id)));
    });

exports.openStream = (key) => bucket().openDownloadStream(new mongoose.Types.ObjectId(key));

exports.remove = async (key) => {
    try {
        await bucket().delete(new mongoose.Types.ObjectId(key));
    } catch (err) {
        // Already gone - nothing to do
        if (!/FileNotFound|File not found/i.test(err.message)) throw err;
    }
};
