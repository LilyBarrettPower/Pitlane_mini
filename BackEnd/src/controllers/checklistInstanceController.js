// Started checklists: start one from a template, link it to an event / car /
// run, tick items off. A checklist completes itself when every required item
// is done, and reopens if one is unticked.

const mongoose = require("mongoose");
const ChecklistInstance = require("../models/ChecklistInstance");
const ChecklistTemplate = require("../models/ChecklistTemplate");
const Event = require("../models/Event");
const Vehicle = require("../models/Vehicle");
const Run = require("../models/Run");
const EventVehicle = require("../models/EventVehicle");
require("../models/User"); // registers the model for populate

const LINK_FIELDS = ["eventId", "vehicleId", "runId"];
const LINK_REQUIRED_MESSAGE = {
    event: "Choose the event this checklist is for",
    vehicle: "Choose the car this checklist is for",
    run: "Choose the run this checklist is for",
};

function isValidId(id) {
    return mongoose.Types.ObjectId.isValid(id);
}

function vehicleLabel(vehicle) {
    if (!vehicle) return "";
    const number = vehicle.racingNumber ? `#${vehicle.racingNumber} ` : "";
    const name = vehicle.name || `${vehicle.make || ""} ${vehicle.model || ""}`.trim();
    return `${number}${name || "Unnamed vehicle"}`;
}

function personName(user) {
    if (!user || !user._id) return null;
    return { _id: user._id, name: user.name || user.email || "Unknown" };
}

function isItemDone(item) {
    if (item.type === "section") return false;
    if (item.type === "passfail") return item.result === "pass" || item.result === "fail";
    return Boolean(item.done);
}

// Done / total counts, and whether everything required is done.
// If nothing is marked required, every item has to be done.
function progressOf(items) {
    const checkable = items.filter((item) => item.type !== "section");
    const required = checkable.filter((item) => item.isRequired);
    const mustDo = required.length ? required : checkable;

    return {
        done: checkable.filter(isItemDone).length,
        total: checkable.length,
        failed: checkable.filter((item) => item.type === "passfail" && item.result === "fail").length,
        complete: mustDo.length > 0 && mustDo.every(isItemDone),
    };
}

// Checks the event / car / run belong to the team. Linking a run also links
// its event and car, so the checklist shows on all three pages.
// Returns { links } or { status, error }.
async function resolveLinks(organisationId, body, appliesTo) {
    for (const field of LINK_FIELDS) {
        if (body[field] && !isValidId(body[field])) return { status: 400, error: "Invalid link" };
    }

    const links = { eventId: null, vehicleId: null, runId: null };

    if (body.runId) {
        const run = await Run.findOne({ _id: body.runId, organisationId, isActive: true }).select("eventVehicleId");
        if (!run) return { status: 404, error: "Run not found" };

        const eventVehicle = await EventVehicle.findOne({ _id: run.eventVehicleId, organisationId }).select("eventId vehicleId");
        if (!eventVehicle) return { status: 404, error: "Run not found" };

        links.runId = run._id;
        links.eventId = eventVehicle.eventId;
        links.vehicleId = eventVehicle.vehicleId;
    } else {
        if (body.eventId) {
            const event = await Event.exists({ _id: body.eventId, organisationId, isActive: true });
            if (!event) return { status: 404, error: "Event not found" };
            links.eventId = body.eventId;
        }

        if (body.vehicleId) {
            const vehicle = await Vehicle.exists({ _id: body.vehicleId, organisationId, isActive: true });
            if (!vehicle) return { status: 404, error: "Vehicle not found" };
            links.vehicleId = body.vehicleId;
        }
    }

    const requiredField = { event: "eventId", vehicle: "vehicleId", run: "runId" }[appliesTo];
    if (requiredField && !links[requiredField]) {
        return { status: 400, error: LINK_REQUIRED_MESSAGE[appliesTo] };
    }

    return { links };
}

function populateInstance(query) {
    return query
        .populate("eventId", "name startDate")
        .populate("vehicleId", "name racingNumber make model")
        .populate("runId", "name eventVehicleId")
        .populate("startedBy", "name email")
        .populate("completedBy", "name email");
}

// The shape lists use: no items, just progress and links
function summarise(instance) {
    const { done, total, failed } = progressOf(instance.items);
    const event = instance.eventId && instance.eventId._id ? instance.eventId : null;
    const vehicle = instance.vehicleId && instance.vehicleId._id ? instance.vehicleId : null;
    const run = instance.runId && instance.runId._id ? instance.runId : null;

    return {
        _id: instance._id,
        name: instance.name,
        category: instance.category,
        appliesTo: instance.appliesTo,
        status: instance.status === "completed" ? "completed" : "open",
        checklistTemplateId: instance.checklistTemplateId,
        progress: { done, total, failed },
        event: event ? { _id: event._id, name: event.name, startDate: event.startDate } : null,
        vehicle: vehicle ? { _id: vehicle._id, label: vehicleLabel(vehicle) } : null,
        run: run ? { _id: run._id, name: run.name || "Unnamed run", eventVehicleId: run.eventVehicleId } : null,
        startedBy: personName(instance.startedBy),
        completedBy: personName(instance.completedBy),
        completedAt: instance.completedAt,
        createdAt: instance.createdAt,
        updatedAt: instance.updatedAt,
    };
}

// Summary plus every item, with who ticked it
function describe(instance) {
    return {
        ...summarise(instance),
        items: instance.items.map((item) => ({
            _id: item._id,
            type: item.type || "check",
            label: item.label,
            notes: item.notes,
            unit: item.unit,
            isRequired: item.isRequired,
            done: isItemDone(item),
            answer: item.answer,
            result: item.result,
            doneAt: item.doneAt,
            doneBy: personName(item.doneBy),
        })),
    };
}

async function loadInstance(organisationId, id) {
    if (!isValidId(id)) return null;
    return populateInstance(
        ChecklistInstance.findOne({ _id: id, organisationId, isActive: true }).populate("items.doneBy", "name email")
    );
}

// POST - start a checklist from a template

exports.createChecklistInstanceFromTemplate = async (req, res) => {
    try {
        const organisationId = req.user.organisationId;
        const { checklistTemplateId } = req.body;

        if (!checklistTemplateId || !isValidId(checklistTemplateId)) {
            return res.status(400).json({ message: "Choose a checklist to start" });
        }

        const template = await ChecklistTemplate.findOne({ _id: checklistTemplateId, organisationId, isActive: true });
        if (!template) return res.status(404).json({ message: "Checklist not found" });

        const { links, status, error } = await resolveLinks(organisationId, req.body, template.appliesTo);
        if (error) return res.status(status).json({ message: error });

        const name = String(req.body.name ?? "").trim().slice(0, 120) || template.name;

        const created = await ChecklistInstance.create({
            organisationId,
            checklistTemplateId: template._id,
            name,
            category: template.category,
            appliesTo: template.appliesTo,
            ...links,
            items: template.items.map((item) => ({
                type: item.type || "check",
                label: item.label,
                notes: item.notes,
                unit: item.unit,
                sortOrder: item.sortOrder,
                isRequired: item.type === "section" ? false : item.isRequired,
            })),
            status: "open",
            startedBy: req.user.userId,
        });

        const checklistInstance = await loadInstance(organisationId, created._id);
        res.status(201).json({ checklistInstance: describe(checklistInstance) });
    } catch (err) {
        console.error("createChecklistInstanceFromTemplate error", err);
        res.status(500).json({ message: "Server error" });
    }
};

// GET - started checklists, filtered by link / status

exports.getChecklistInstances = async (req, res) => {
    try {
        const organisationId = req.user.organisationId;
        const { eventId, vehicleId, runId, status, checklistTemplateId } = req.query;

        const filter = { organisationId, isActive: true };

        for (const [field, value] of Object.entries({ eventId, vehicleId, runId, checklistTemplateId })) {
            if (value === undefined) continue;
            if (!isValidId(value)) return res.json({ checklistInstances: [] });
            filter[field] = value;
        }

        if (status === "open") filter.status = { $ne: "completed" };
        if (status === "completed") filter.status = "completed";

        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 200, 1), 500);

        const instances = await populateInstance(
            ChecklistInstance.find(filter).sort({ createdAt: -1 }).limit(limit)
        );

        res.json({ checklistInstances: instances.map(summarise) });
    } catch (err) {
        console.error("getChecklistInstances error", err);
        res.status(500).json({ message: "Server error" });
    }
};

// GET - one checklist with its items

exports.getChecklistInstanceById = async (req, res) => {
    try {
        const checklistInstance = await loadInstance(req.user.organisationId, req.params.id);
        if (!checklistInstance) return res.status(404).json({ message: "Checklist not found" });

        res.json({ checklistInstance: describe(checklistInstance) });
    } catch (err) {
        console.error("getChecklistInstanceById error", err);
        res.status(500).json({ message: "Server error" });
    }
};

// PATCH - rename, or change what it's linked to.
// When any link is sent, the links are replaced: { eventId, vehicleId, runId }
// (leave one out or send null to unlink it).

exports.updateChecklistInstance = async (req, res) => {
    try {
        const organisationId = req.user.organisationId;
        const existing = await ChecklistInstance.findOne({
            _id: isValidId(req.params.id) ? req.params.id : null,
            organisationId,
            isActive: true,
        }).select("appliesTo");
        if (!existing) return res.status(404).json({ message: "Checklist not found" });

        const update = {};

        if (req.body.name !== undefined) {
            const name = String(req.body.name ?? "").trim();
            if (!name) return res.status(400).json({ message: "Checklist name is required" });
            update.name = name.slice(0, 120);
        }

        if (LINK_FIELDS.some((field) => req.body[field] !== undefined)) {
            const { links, status, error } = await resolveLinks(organisationId, req.body, existing.appliesTo);
            if (error) return res.status(status).json({ message: error });
            Object.assign(update, links);
        }

        await ChecklistInstance.updateOne({ _id: existing._id, organisationId }, update, { runValidators: true });

        const checklistInstance = await loadInstance(organisationId, existing._id);
        res.json({ checklistInstance: describe(checklistInstance) });
    } catch (err) {
        console.error("updateChecklistInstance error", err);
        res.status(500).json({ message: "Server error" });
    }
};

// PATCH - tick / untick one item.
// check: { done }   answer: { answer } (an answer ticks it)   passfail: { result: "pass" | "fail" | null }

exports.updateChecklistItem = async (req, res) => {
    try {
        const organisationId = req.user.organisationId;
        const { id, itemId } = req.params;

        if (!isValidId(id) || !isValidId(itemId)) return res.status(404).json({ message: "Checklist item not found" });

        const instance = await ChecklistInstance.findOne({ _id: id, organisationId, isActive: true, "items._id": itemId });
        if (!instance) return res.status(404).json({ message: "Checklist item not found" });

        const item = instance.items.id(itemId);
        const set = {};

        if (item.type === "section") {
            return res.status(400).json({ message: "Section headings can't be ticked" });
        } else if (item.type === "answer") {
            if (req.body.answer === undefined) return res.status(400).json({ message: "Enter an answer" });
            const answer = String(req.body.answer ?? "").trim().slice(0, 500);
            set["items.$.answer"] = answer;
            set["items.$.done"] = answer !== "";
        } else if (item.type === "passfail") {
            const result = ["pass", "fail"].includes(req.body.result) ? req.body.result : null;
            if (req.body.result !== null && !result) return res.status(400).json({ message: "Choose Pass or Fail" });
            set["items.$.result"] = result;
            set["items.$.done"] = result !== null;
        } else {
            set["items.$.done"] = Boolean(req.body.done);
        }

        const nowDone = set["items.$.done"];
        set["items.$.doneAt"] = nowDone ? new Date() : null;
        set["items.$.doneBy"] = nowDone ? req.user.userId : null;

        // Update just this item, so two people ticking at once don't overwrite each other
        await ChecklistInstance.updateOne({ _id: id, organisationId, "items._id": itemId }, { $set: set });

        // Then work out whether the checklist is now complete (or reopened)
        const updated = await ChecklistInstance.findOne({ _id: id, organisationId });
        const { complete } = progressOf(updated.items);
        const wasComplete = updated.status === "completed";

        if (complete && !wasComplete) {
            await ChecklistInstance.updateOne(
                { _id: id, organisationId },
                { status: "completed", completedAt: new Date(), completedBy: req.user.userId }
            );
        } else if (!complete && wasComplete) {
            await ChecklistInstance.updateOne(
                { _id: id, organisationId },
                { status: "open", completedAt: null, completedBy: null }
            );
        }

        const checklistInstance = await loadInstance(organisationId, id);
        res.json({ checklistInstance: describe(checklistInstance) });
    } catch (err) {
        console.error("updateChecklistItem error", err);
        res.status(500).json({ message: "Server error" });
    }
};

// DELETE - archive a started checklist

exports.archiveChecklistInstance = async (req, res) => {
    try {
        if (!isValidId(req.params.id)) return res.status(404).json({ message: "Checklist not found" });

        const checklistInstance = await ChecklistInstance.findOneAndUpdate(
            { _id: req.params.id, organisationId: req.user.organisationId },
            { isActive: false },
            { new: true }
        );

        if (!checklistInstance) return res.status(404).json({ message: "Checklist not found" });

        res.json({ message: "Checklist removed" });
    } catch (err) {
        console.error("archiveChecklistInstance error", err);
        res.status(500).json({ message: "Server error" });
    }
};

// PATCH - bring back an archived checklist

exports.unarchiveChecklistInstance = async (req, res) => {
    try {
        if (!isValidId(req.params.id)) return res.status(404).json({ message: "Checklist not found" });

        const checklistInstance = await ChecklistInstance.findOneAndUpdate(
            { _id: req.params.id, organisationId: req.user.organisationId },
            { isActive: true },
            { new: true }
        );

        if (!checklistInstance) return res.status(404).json({ message: "Checklist not found" });

        res.json({ message: "Checklist restored" });
    } catch (err) {
        console.error("unarchiveChecklistInstance error", err);
        res.status(500).json({ message: "Server error" });
    }
};

exports.progressOf = progressOf;
exports.summarise = summarise;
exports.populateInstance = populateInstance;
