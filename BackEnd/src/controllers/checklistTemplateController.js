// The team's checklist templates (Checklists > Templates), plus copying
// ready-made ones from the built-in library.

const mongoose = require("mongoose");
const ChecklistTemplate = require("../models/ChecklistTemplate");
const { ITEM_TYPES } = require("../models/ChecklistTemplate");
const { CHECKLIST_LIBRARY, findLibraryChecklist } = require("../data/checklistLibrary");

const APPLIES_TO = ["event", "vehicle", "run", "general"];
const MAX_ITEMS = 300;

// Checks and tidies the items sent from the template editor.
// Returns { items } or { error }.
function cleanItems(items) {
    if (!Array.isArray(items)) return { error: "Add at least one item to tick" };
    if (items.length > MAX_ITEMS) return { error: `A checklist can have up to ${MAX_ITEMS} items` };

    const cleaned = [];
    for (const raw of items) {
        if (!raw || typeof raw !== "object") return { error: "Invalid checklist item" };

        const type = ITEM_TYPES.includes(raw.type) ? raw.type : "check";
        const label = String(raw.label ?? "").trim();
        if (!label) return { error: type === "section" ? "Every section needs a heading" : "Every item needs a label" };
        if (label.length > 200) return { error: "Item labels can be up to 200 characters" };

        cleaned.push({
            type,
            label,
            notes: type === "section" ? "" : String(raw.notes ?? "").trim().slice(0, 1000),
            unit: type === "answer" ? String(raw.unit ?? "").trim().slice(0, 20) : "",
            isRequired: type === "section" ? false : raw.isRequired !== false,
            sortOrder: cleaned.length,
        });
    }

    if (!cleaned.some((item) => item.type !== "section")) {
        return { error: "Add at least one item to tick" };
    }

    return { items: cleaned };
}

// Checks the name/category/etc. Only fields that were sent are returned,
// so it works for both create and update. Returns { fields } or { error }.
function cleanFields(body, { requireAll }) {
    const fields = {};

    if (requireAll || body.name !== undefined) {
        const name = String(body.name ?? "").trim();
        if (!name) return { error: "Checklist name is required" };
        if (name.length > 120) return { error: "Checklist names can be up to 120 characters" };
        fields.name = name;
    }

    if (body.category !== undefined) {
        fields.category = String(body.category ?? "").trim().slice(0, 40) || "Other";
    }

    if (body.appliesTo !== undefined) {
        if (!APPLIES_TO.includes(body.appliesTo)) return { error: "Choose what this checklist is for" };
        fields.appliesTo = body.appliesTo;
    }

    if (body.description !== undefined) {
        fields.description = String(body.description ?? "").trim().slice(0, 1000);
    }

    if (requireAll || body.items !== undefined) {
        const { items, error } = cleanItems(body.items);
        if (error) return { error };
        fields.items = items;
    }

    return { fields };
}

// A name that isn't already used, e.g. "Run book (copy)", "Run book (copy 2)"
async function uniqueCopyName(organisationId, name) {
    const base = `${name} (copy`.slice(0, 110);
    for (let n = 1; n < 50; n++) {
        const candidate = n === 1 ? `${base})` : `${base} ${n})`;
        const exists = await ChecklistTemplate.exists({ organisationId, isActive: true, name: candidate });
        if (!exists) return candidate;
    }
    return `${base} ${Date.now()})`;
}

function isValidId(id) {
    return mongoose.Types.ObjectId.isValid(id);
}

// GET - the team's templates

exports.getChecklistTemplates = async (req, res) => {
    try {
        const checklistTemplates = await ChecklistTemplate.find({
            organisationId: req.user.organisationId,
            isActive: true,
        }).sort({ category: 1, name: 1 });

        res.json({ checklistTemplates });
    } catch (err) {
        console.error("getChecklistTemplates error", err);
        res.status(500).json({ message: "Server error" });
    }
};

// GET - one template

exports.getChecklistTemplateById = async (req, res) => {
    try {
        if (!isValidId(req.params.id)) return res.status(404).json({ message: "Checklist not found" });

        const checklistTemplate = await ChecklistTemplate.findOne({
            _id: req.params.id,
            organisationId: req.user.organisationId,
            isActive: true,
        });

        if (!checklistTemplate) return res.status(404).json({ message: "Checklist not found" });

        res.json({ checklistTemplate });
    } catch (err) {
        console.error("getChecklistTemplateById error", err);
        res.status(500).json({ message: "Server error" });
    }
};

// POST - new template

exports.createChecklistTemplate = async (req, res) => {
    try {
        const { fields, error } = cleanFields(req.body, { requireAll: true });
        if (error) return res.status(400).json({ message: error });

        const checklistTemplate = await ChecklistTemplate.create({
            ...fields,
            organisationId: req.user.organisationId,
            createdBy: req.user.userId,
        });

        res.status(201).json({ checklistTemplate });
    } catch (err) {
        console.error("createChecklistTemplate error", err);
        res.status(500).json({ message: "Server error" });
    }
};

// PATCH - edit a template. Checklists already started keep their own copy.

exports.updateChecklistTemplate = async (req, res) => {
    try {
        if (!isValidId(req.params.id)) return res.status(404).json({ message: "Checklist not found" });

        const { fields, error } = cleanFields(req.body, { requireAll: false });
        if (error) return res.status(400).json({ message: error });

        const checklistTemplate = await ChecklistTemplate.findOneAndUpdate(
            { _id: req.params.id, organisationId: req.user.organisationId, isActive: true },
            fields,
            { new: true, runValidators: true }
        );

        if (!checklistTemplate) return res.status(404).json({ message: "Checklist not found" });

        res.json({ checklistTemplate });
    } catch (err) {
        console.error("updateChecklistTemplate error", err);
        res.status(500).json({ message: "Server error" });
    }
};

// POST - copy a template

exports.duplicateChecklistTemplate = async (req, res) => {
    try {
        if (!isValidId(req.params.id)) return res.status(404).json({ message: "Checklist not found" });

        const organisationId = req.user.organisationId;
        const original = await ChecklistTemplate.findOne({ _id: req.params.id, organisationId, isActive: true });
        if (!original) return res.status(404).json({ message: "Checklist not found" });

        const checklistTemplate = await ChecklistTemplate.create({
            organisationId,
            name: await uniqueCopyName(organisationId, original.name),
            category: original.category,
            appliesTo: original.appliesTo,
            description: original.description,
            items: original.items.map((item) => ({
                type: item.type,
                label: item.label,
                notes: item.notes,
                unit: item.unit,
                isRequired: item.isRequired,
                sortOrder: item.sortOrder,
            })),
            createdBy: req.user.userId,
        });

        res.status(201).json({ checklistTemplate });
    } catch (err) {
        console.error("duplicateChecklistTemplate error", err);
        res.status(500).json({ message: "Server error" });
    }
};

// DELETE - archive a template (started checklists are kept)

exports.archiveChecklistTemplate = async (req, res) => {
    try {
        if (!isValidId(req.params.id)) return res.status(404).json({ message: "Checklist not found" });

        const checklistTemplate = await ChecklistTemplate.findOneAndUpdate(
            { _id: req.params.id, organisationId: req.user.organisationId },
            { isActive: false },
            { new: true }
        );

        if (!checklistTemplate) return res.status(404).json({ message: "Checklist not found" });

        res.json({ message: "Checklist removed", checklistTemplate });
    } catch (err) {
        console.error("archiveChecklistTemplate error", err);
        res.status(500).json({ message: "Server error" });
    }
};

// PATCH - bring back an archived template

exports.unarchiveChecklistTemplate = async (req, res) => {
    try {
        if (!isValidId(req.params.id)) return res.status(404).json({ message: "Checklist not found" });

        const checklistTemplate = await ChecklistTemplate.findOneAndUpdate(
            { _id: req.params.id, organisationId: req.user.organisationId },
            { isActive: true },
            { new: true }
        );

        if (!checklistTemplate) return res.status(404).json({ message: "Checklist not found" });

        res.json({ message: "Checklist restored", checklistTemplate });
    } catch (err) {
        console.error("unarchiveChecklistTemplate error", err);
        res.status(500).json({ message: "Server error" });
    }
};

// GET - the built-in library, marking which ones the team has already added

exports.getChecklistLibrary = async (req, res) => {
    try {
        const added = await ChecklistTemplate.find({
            organisationId: req.user.organisationId,
            isActive: true,
            libraryKey: { $ne: null },
        }).select("libraryKey");
        const addedKeys = new Set(added.map((template) => template.libraryKey));

        res.json({
            checklists: CHECKLIST_LIBRARY.map((checklist) => ({
                key: checklist.key,
                name: checklist.name,
                category: checklist.category || "Other",
                appliesTo: checklist.appliesTo || "general",
                description: checklist.description || "",
                itemCount: checklist.items.filter((item) => item.type !== "section").length,
                added: addedKeys.has(checklist.key),
            })),
        });
    } catch (err) {
        console.error("getChecklistLibrary error", err);
        res.status(500).json({ message: "Server error" });
    }
};

// POST - copy a library checklist into the team's templates

exports.addChecklistFromLibrary = async (req, res) => {
    try {
        const libraryChecklist = findLibraryChecklist(req.body.key);
        if (!libraryChecklist) return res.status(404).json({ message: "Checklist not found in the library" });

        const { fields, error } = cleanFields(libraryChecklist, { requireAll: true });
        if (error) return res.status(500).json({ message: "This library checklist is invalid" });

        const checklistTemplate = await ChecklistTemplate.create({
            ...fields,
            organisationId: req.user.organisationId,
            libraryKey: libraryChecklist.key,
            createdBy: req.user.userId,
        });

        res.status(201).json({ checklistTemplate });
    } catch (err) {
        console.error("addChecklistFromLibrary error", err);
        res.status(500).json({ message: "Server error" });
    }
};
