// A started checklist: a copy of a template's items that people tick off.
// It can be linked to an event, a car and/or a run so it shows up on those pages.

const mongoose = require("mongoose");

const ChecklistInstanceItemSchema = new mongoose.Schema({
    type: {
        type: String,
        enum: ["section", "check", "answer", "passfail"],
        default: "check",
    },
    label: {
        type: String,
        required: true,
        trim: true,
    },
    notes: {
        type: String,
        default: "",
    },
    unit: {
        type: String,
        default: "",
    },
    sortOrder: {
        type: Number,
        default: 0,
    },
    isRequired: {
        type: Boolean,
        default: true,
    },
    done: {
        type: Boolean,
        default: false,
    },
    // Value entered for "answer" items
    answer: {
        type: String,
        default: "",
    },
    // For "passfail" items
    result: {
        type: String,
        enum: ["pass", "fail", null],
        default: null,
    },
    doneAt: {
        type: Date,
        default: null,
    },
    doneBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        default: null,
    },
});

const ChecklistInstanceSchema = new mongoose.Schema(
    {
        organisationId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Organisation",
            required: true,
        },
        checklistTemplateId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "ChecklistTemplate",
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
        },
        appliesTo: {
            type: String,
            enum: ["event", "vehicle", "run", "general"],
            default: "general",
        },
        eventId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Event",
            default: null,
        },
        vehicleId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Vehicle",
            default: null,
        },
        runId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Run",
            default: null,
        },
        // "archived" is only kept for older records - archiving sets isActive
        status: {
            type: String,
            enum: ["open", "completed", "archived"],
            default: "open",
        },
        items: {
            type: [ChecklistInstanceItemSchema],
            default: [],
            validate: {
                validator: (items) => items.length > 0,
                message: "At least one checklist item is required",
            },
        },
        startedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            default: null,
        },
        completedAt: {
            type: Date,
            default: null,
        },
        completedBy: {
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

ChecklistInstanceSchema.index({ organisationId: 1, isActive: 1, eventId: 1 });
ChecklistInstanceSchema.index({ organisationId: 1, isActive: 1, vehicleId: 1 });
ChecklistInstanceSchema.index({ organisationId: 1, isActive: 1, runId: 1 });

module.exports = mongoose.model("ChecklistInstance", ChecklistInstanceSchema);
