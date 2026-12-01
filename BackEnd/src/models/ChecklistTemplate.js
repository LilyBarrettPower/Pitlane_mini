// A team's reusable checklist (e.g. "Pre-event setup", "Run book").
// Starting one copies its items into a ChecklistInstance, so editing the
// template later never changes checklists that were already started.

const mongoose = require("mongoose");

const ITEM_TYPES = ["section", "check", "answer", "passfail"];

const ChecklistTemplateItemSchema = new mongoose.Schema({
    // section = a heading (e.g. "Brakes"), check = tick box,
    // answer = tick by entering a value (e.g. "Fuel added"), passfail = Pass / Fail
    type: {
        type: String,
        enum: ITEM_TYPES,
        default: "check",
    },
    label: {
        type: String,
        required: true,
        trim: true,
        maxlength: 200,
    },
    notes: {
        type: String,
        default: "",
        maxlength: 1000,
    },
    // Shown after the answer box for "answer" items, e.g. "L" or "psi"
    unit: {
        type: String,
        default: "",
        maxlength: 20,
    },
    sortOrder: {
        type: Number,
        default: 0,
    },
    isRequired: {
        type: Boolean,
        default: true,
    },
});

const ChecklistTemplateSchema = new mongoose.Schema(
    {
        organisationId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Organisation",
            required: true,
        },
        // Set when the template was copied from the built-in library
        libraryKey: {
            type: String,
            default: null,
        },
        name: {
            type: String,
            required: true,
            trim: true,
            maxlength: 120,
        },
        category: {
            type: String,
            trim: true,
            default: "Other",
            maxlength: 40,
        },
        // What the checklist must be linked to when it's started
        appliesTo: {
            type: String,
            enum: ["event", "vehicle", "run", "general"],
            default: "general",
        },
        description: {
            type: String,
            default: "",
            maxlength: 1000,
        },
        items: {
            type: [ChecklistTemplateItemSchema],
            default: [],
            validate: {
                validator: (items) => items.some((item) => item.type !== "section"),
                message: "Add at least one item to tick",
            },
        },
        createdBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        isActive: {
            type: Boolean,
            default: true,
        },
    },
    { timestamps: true }
);

ChecklistTemplateSchema.index({ organisationId: 1, isActive: 1, name: 1 });

module.exports = mongoose.model("ChecklistTemplate", ChecklistTemplateSchema);
module.exports.ITEM_TYPES = ITEM_TYPES;
