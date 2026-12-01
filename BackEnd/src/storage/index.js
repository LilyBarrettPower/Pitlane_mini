// Where uploaded files (attachments) are kept.
//
// Every storage driver has the same three functions:
//   save(buffer, { fileName, contentType })  -> resolves to a storage key (string)
//   openStream(key)                          -> a readable stream of the file
//   remove(key)                              -> deletes the file
//
// The rest of the app only ever talks to this module, so moving to a cloud
// service (Cloudinary, Amazon S3, ...) means writing e.g. s3Storage.js with
// those three functions and setting FILE_STORAGE=s3 - no other changes.

const drivers = {
    mongo: () => require("./mongoStorage"),
};

const name = process.env.FILE_STORAGE || "mongo";

if (!drivers[name]) {
    throw new Error(`Unknown FILE_STORAGE "${name}". Options: ${Object.keys(drivers).join(", ")}`);
}

module.exports = drivers[name]();
module.exports.driverName = name;
