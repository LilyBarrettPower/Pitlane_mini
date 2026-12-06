const Run = require("../models/Run");
const Tyre = require("../models/Tyre");
const TyreRun = require("../models/TyreRun");
const EventVehicle = require("../models/EventVehicle");
const Event = require("../models/Event");
const TyrePressureCheck = require("../models/TyrePressureCheck");
const Track = require("../models/Track"); // registers the model for populate("trackId")
const pickFields = require("../utils/pickFields");


async function updateTyreMileageForRun(
    tyreRun,
    runDistanceKm,
    organisationId
) {
    const corners = ["LF", "RF", "LR", "RR"];

    for (const corner of corners) {
        const tyreId = tyreRun.tyres?.[corner];

        if (!tyreId) continue;

        const previousDistance = tyreRun.distanceKm?.[corner] ?? 0;

        // Rounded to the metre: track length x laps creates tiny floating
        // point errors (e.g. 168.39999999) that would otherwise pile up
        const mileageDifference =
            Math.round((runDistanceKm - previousDistance) * 1000) / 1000;

        if (mileageDifference === 0) {
            continue;
        }

        const updatedTyre = await Tyre.findOneAndUpdate(
            {
                _id: tyreId,
                organisationId,
                isActive: true,
            },
            [
                {
                    $set: {
                        // Rounding the new total also cleans up any long
                        // decimals already saved on the tyre
                        kmTotal: {
                            $round: [
                                {
                                    $add: [
                                        {$ifNull: ["$kmTotal", 0]},
                                        mileageDifference,
                                    ],
                                },
                                3,
                            ],
                        },
                    },
                },
                {
                    $set: {
                        condition: {
                            $cond: [
                                {$gt: ["$kmTotal", 0]},
                                "Used",
                                "$condition",
                            ],
                        },
                    },
                },
            ],
            {new: true}
        );

        if (!updatedTyre) {
            throw new Error(
                `Unable to update mileage for tyre ${tyreId}`
            );
        }

        tyreRun.distanceKm[corner] = runDistanceKm;
    }

    await tyreRun.save();
}

exports.updateTyreMileageForRun = updateTyreMileageForRun;

// Takes a tyre run's km and heat cycles off its tyres (direction -1), or
// puts them back (direction 1) - used when a run or tyre run is archived /
// unarchived. Totals never go below 0. Archived tyres are included so their
// history stays right if they're brought back.
async function applyTyreRunToTyres(tyreRun, organisationId, direction) {
    for (const corner of ["LF", "RF", "LR", "RR"]) {
        const tyreId = tyreRun.tyres?.[corner];
        if (!tyreId) continue;

        const km = Math.round((tyreRun.distanceKm?.[corner] ?? 0) * 1000) / 1000;
        const heatCycles = tyreRun.heatCycleIncrement?.[corner] ?? 1;
        if (!km && !heatCycles) continue;

        await Tyre.updateOne({ _id: tyreId, organisationId }, [
            {
                $set: {
                    kmTotal: {
                        $max: [0, { $round: [{ $add: [{ $ifNull: ["$kmTotal", 0] }, direction * km] }, 3] }],
                    },
                    heatCycles: {
                        $max: [0, { $add: [{ $ifNull: ["$heatCycles", 0] }, direction * heatCycles] }],
                    },
                },
            },
        ]);
    }
}

// Same, for every active tyre run on a run
async function applyRunToTyres(runId, organisationId, direction) {
    const tyreRuns = await TyreRun.find({ organisationId, runId, isActive: true });
    for (const tyreRun of tyreRuns) {
        await applyTyreRunToTyres(tyreRun, organisationId, direction);
    }
}

exports.applyRunToTyres = applyRunToTyres;

// POST - create a tyre run

exports.createTyreRun = async (req, res) => {
    try {

        const organisationId = req.user.organisationId;

        const {
            runId,
            tyres,
            coldPsi = {},
            hotPsi = {},
            coldTempC = {},
            hotTempC = {},
            distanceKm = {},
            heatCycleIncrement = {},
            notes = "",
        } = req.body;

        if (
            !runId ||
            !tyres ||
            !tyres.LF ||
            !tyres.RF ||
            !tyres.LR ||
            !tyres.RR
        ) {
            return res.status(400).json({
                message: "runId and tyres LF, RF, LR, RR are required",
            });
        }

        // Safety: ensure run belongs to this org
        const run = await Run.findOne({ _id: runId, organisationId, isActive: true });
        if (!run) {
            return res.status(404).json({ message: "Run not found" });
        }

        // Safety: ensure all tyres belong to this org
        const tyreIds = [tyres.LF, tyres.RF, tyres.LR, tyres.RR];
        const foundTyres = await Tyre.find({
            _id: { $in: tyreIds },
            organisationId,
            isActive: true,
        });

        if (foundTyres.length !== 4) {
            return res.status(404).json({ message: "One or more tyres not found" });
        }

        const tyreRun = await TyreRun.create({
            organisationId,
            runId,
            tyres,
            coldPsi: coldPsi || {},
            hotPsi: hotPsi || {},
            coldTempC: coldTempC || {},
            hotTempC: hotTempC || {},
            distanceKm: {
                LF: distanceKm?.LF ?? 0,
                RF: distanceKm?.RF ?? 0,
                LR: distanceKm?.LR ?? 0,
                RR: distanceKm?.RR ?? 0,
            },
            heatCycleIncrement: {
                LF: heatCycleIncrement?.LF ?? 1,
                RF: heatCycleIncrement?.RF ?? 1,
                LR: heatCycleIncrement?.LR ?? 1,
                RR: heatCycleIncrement?.RR ?? 1,
            },
            notes: notes || "",
        });

        // Update tyre totals
        await Tyre.findOneAndUpdate(
            { _id: tyres.LF, organisationId },
            {
                $inc: {
                    // kmTotal: distanceKm?.LF ?? 0,
                    heatCycles: heatCycleIncrement?.LF ?? 1,
                },
            }
        );

        await Tyre.findOneAndUpdate(
            { _id: tyres.RF, organisationId },
            {
                $inc: {
                    // kmTotal: distanceKm?.RF ?? 0,
                    heatCycles: heatCycleIncrement?.RF ?? 1,
                },
            }
        );

        await Tyre.findOneAndUpdate(
            { _id: tyres.LR, organisationId },
            {
                $inc: {
                    // kmTotal: distanceKm?.LR ?? 0,
                    heatCycles: heatCycleIncrement?.LR ?? 1,
                },
            }
        );

        await Tyre.findOneAndUpdate(
            { _id: tyres.RR, organisationId },
            {
                $inc: {
                    // kmTotal: distanceKm?.RR ?? 0,
                    heatCycles: heatCycleIncrement?.RR ?? 1,
                },
            }
        );

        res.status(201).json({ tyreRun });
    } catch (err) {
        console.error("createTyreRun error", err);

        if (err.code === 11000) {
            return res.status(409).json({
                message: "A tyre run already exists for this run",
            });
        }

        res.status(500).json({ message: "Server error" });
    }
};



// GET Tyre Runs

exports.getTyreRuns = async (req, res) => {
    try {
        const organisationId = req.user.organisationId;
        const { runId } = req.query;

        const filter = {
            organisationId,
            isActive: true,
        };

        if (runId) filter.runId = runId;

        const tyreRuns = await TyreRun.find(filter).sort({ createdAt: -1 });
        res.json({ tyreRuns });
    } catch (err) {
        console.error("getTyreRuns error", err);
        res.status(500).json({ message: "Server error" });
    }
};


// GET tyre run by ID:

exports.getTyreRunById = async (req, res) => {
    try {
        const organisationId = req.user.organisationId;
        const { id } = req.params;

        const tyreRun = await TyreRun.findOne({
            _id: id,
            organisationId
        });

        if (!tyreRun) {
            return res.status(404).json({ message: "Tyre Run not found" });
        }

        res.json({ tyreRun });
    } catch (err) {
        console.error("get TyreRunById error", err);
        res.status(500).json({ message: "Server error" })
    }
}

// Update tyre run - readings and notes only. The tyres and distances drive
// tyre mileage, so they can't be changed here.

exports.updateTyreRun = async (req, res) => {
    try {
        const { id } = req.params;
        const organisationId = req.user.organisationId;

        const updates = pickFields(req.body, ["coldPsi", "hotPsi", "coldTempC", "hotTempC", "notes"]);

        const tyreRun = await TyreRun.findOneAndUpdate(
            { _id: id, organisationId, isActive: true },
            updates,
            { new: true, runValidators: true }
        );

        if (!tyreRun) {
            return res.status(404).json({ message: "Tyre Run Not Found" });
        }
        res.json({ tyreRun });
    } catch (err) {
        console.error("Update Tyre Run error", err);
        res.status(500).json({ message: "Server Error" });
    }
};

// True when the tyre run's run is active, i.e. its km currently count on the tyres
async function runIsActive(runId, organisationId) {
    return Boolean(await Run.exists({ _id: runId, organisationId, isActive: true }));
}

// Archive / delete tyre run - takes its km and heat cycles off the tyres

exports.archiveTyreRun = async (req, res) => {
    try {
        const { id } = req.params;
        const organisationId = req.user.organisationId;

        const tyreRun = await TyreRun.findOne({ _id: id, organisationId });
        if (!tyreRun) {
            return res.status(404).json({ message: "Tyre Run Not Found" });
        }

        if (tyreRun.isActive) {
            tyreRun.isActive = false;
            await tyreRun.save();
            // If the run itself is archived its mileage is already off the tyres
            if (await runIsActive(tyreRun.runId, organisationId)) {
                await applyTyreRunToTyres(tyreRun, organisationId, -1);
            }
        }

        res.json({ message: "Tyre Run Archived", tyreRun });
    } catch (err) {
        console.error("Archive tyre run error", err);
        res.status(500).json({ message: "Server Error" });
    }
};


// Unarchive a tyre run - puts its km and heat cycles back on the tyres

exports.unarchiveTyreRun = async (req, res) => {
    try {
        const { id } = req.params;
        const organisationId = req.user.organisationId;

        const tyreRun = await TyreRun.findOne({ _id: id, organisationId });
        if (!tyreRun) {
            return res.status(404).json({ message: "Tyre Run Not Found" });
        }

        if (!tyreRun.isActive) {
            tyreRun.isActive = true;
            await tyreRun.save();
            if (await runIsActive(tyreRun.runId, organisationId)) {
                await applyTyreRunToTyres(tyreRun, organisationId, 1);
            }
        }

        res.json({ message: "Tyre Run Unarchived", tyreRun });
    } catch (err) {
        console.error("Unarchive tyre run error", err);
        res.status(500).json({ message: "Server Error" });
    }
};

exports.getTyreSetHistory = async (req, res) => {
    try {
        const organisationId = req.user.organisationId;
        const { vehicleId, currentSet } = req.query;

        if (!vehicleId || !currentSet) {
            return res.status(400).json({
                message: "vehicleId and currentSet are required",
            });
        }

        const tyres = await Tyre.find({
            organisationId,
            vehicleId,
            currentSet,
        });
        if (tyres.length === 0) {
            return res.json({ history: [] });
        }
        const tyreIds = tyres.map((tyre) =>
            String(tyre._id)
        );

        const tyreRuns = await TyreRun.find({
            organisationId,
            isActive: true,
            $or: [
                { "tyres.LF": { $in: tyreIds } },
                { "tyres.RF": { $in: tyreIds } },
                { "tyres.LR": { $in: tyreIds } },
                { "tyres.RR": { $in: tyreIds } },
            ],
        });

        const history = [];

        for (const tyreRun of tyreRuns) {
            const run = await Run.findOne({
                _id: tyreRun.runId,
                organisationId,
            });

            if (!run) continue;

            const eventVehicle = await EventVehicle.findOne({
                _id: run.eventVehicleId,
                organisationId,
            }).populate("eventId");

            if (!eventVehicle) continue;

            const pressureChecks =
                await TyrePressureCheck.find({
                    organisationId,
                    tyreRunId: tyreRun._id,
                    isActive: true,
                }).sort({
                    recordedAt: 1,
                    createdAt: 1,
                });
            history.push({
                eventName:
                    eventVehicle.eventId?.name ||
                    "Unknown Event",

                eventId:
                    eventVehicle.eventId?._id,

                runName:
                    run.name || "Unnamed Run",

                runId:
                    run._id,

                lapsDone:
                    run.lapsDone ?? 0,

                tyreRunId:
                    tyreRun._id,

                pressureChecks,
            });
        }
        res.json({ history });
    } catch (err) {
        console.error("getTyreSetHistory error", err);
        res.status(500).json({
            message: "Server error",
        });
    }
};

exports.getTyreHistoryForEventVehicle = async (req, res) => {
    try {
        const organisationId = req.user.organisationId;
        const {eventVehicleId} = req.params;

        const runs = await Run.find({
            organisationId,
            eventVehicleId,
            isActive: true,
        }).sort({ createdAt: 1});

        const history = [];

        for (const run of runs) {
            const tyreRun = await TyreRun.findOne({
                organisationId,
                runId: run._id,
                isActive: true,
            })
                .populate("tyres.LF")
                .populate("tyres.RF")
                .populate("tyres.LR")
                .populate("tyres.RR")

            if (!tyreRun) {
                continue;
            }

            const pressureChecks = 
                await TyrePressureCheck.find({
                    organisationId,
                    tyreRunId: tyreRun._id,
                    isActive: true,
                }).sort({
                    recordedAt: 1,
                    createdAt: 1,
                });
            
            history.push({
                run: {
                    _id: run._id,
                    name: run.name,
                    lapsDone: run.lapsDone,
                    outTime: run.outTime,
                    inTime: run.inTime,
                },

                tyreRun: {
                    _id: tyreRun._id,
                    tyres: tyreRun.tyres,
                },
                pressureChecks,
            });
        }

        res.json({ history });
    } catch (err) {
        console.error("GetTyreHistoryForEventVehicle error", err);
        res.status(500).json({
            message: "Server error",
        });
    }
};

// GET - every event a single tyre has been used at, one summary row per event:
// { eventId, eventName, startDate, endDate, trackName, corners, runCount, laps, distanceKm }
exports.getTyreEventHistory = async (req, res) => {
    try {
        const organisationId = req.user.organisationId;
        const { tyreId } = req.params;
        const corners = ["LF", "RF", "LR", "RR"];

        const tyre = await Tyre.findOne({ _id: tyreId, organisationId });

        if (!tyre) {
            return res.status(404).json({ message: "Tyre not found" });
        }

        const tyreRuns = await TyreRun.find({
            organisationId,
            isActive: true,
            $or: corners.map((corner) => ({ [`tyres.${corner}`]: tyre._id })),
        });

        if (tyreRuns.length === 0) {
            return res.json({ events: [] });
        }

        // Load runs, event vehicles and events in batches rather than one
        // query per tyre run.
        const runs = await Run.find({
            _id: { $in: tyreRuns.map((tyreRun) => tyreRun.runId) },
            organisationId,
            isActive: true,
        });
        const runById = new Map(runs.map((run) => [String(run._id), run]));

        const eventVehicles = await EventVehicle.find({
            _id: { $in: runs.map((run) => run.eventVehicleId) },
            organisationId,
        });
        const eventVehicleById = new Map(
            eventVehicles.map((eventVehicle) => [String(eventVehicle._id), eventVehicle])
        );

        const events = await Event.find({
            _id: { $in: eventVehicles.map((eventVehicle) => eventVehicle.eventId) },
            organisationId,
            isActive: true,
        }).populate("trackId", "name");
        const eventById = new Map(events.map((event) => [String(event._id), event]));

        const summaryByEventId = new Map();

        for (const tyreRun of tyreRuns) {
            const run = runById.get(String(tyreRun.runId));
            if (!run) continue;

            const eventVehicle = eventVehicleById.get(String(run.eventVehicleId));
            if (!eventVehicle) continue;

            const event = eventById.get(String(eventVehicle.eventId));
            if (!event) continue;

            const corner = corners.find(
                (c) => String(tyreRun.tyres?.[c]) === String(tyre._id)
            );

            const key = String(event._id);
            if (!summaryByEventId.has(key)) {
                summaryByEventId.set(key, {
                    eventId: event._id,
                    eventName: event.name,
                    startDate: event.startDate,
                    endDate: event.endDate,
                    trackName: event.trackId?.name || "",
                    corners: [],
                    runCount: 0,
                    laps: 0,
                    distanceKm: 0,
                });
            }

            const summary = summaryByEventId.get(key);

            if (corner && !summary.corners.includes(corner)) {
                summary.corners.push(corner);
            }
            summary.runCount += 1;
            summary.laps += run.lapsDone ?? 0;
            summary.distanceKm += corner ? tyreRun.distanceKm?.[corner] ?? 0 : 0;
        }

        const result = [...summaryByEventId.values()]
            .map((summary) => ({
                ...summary,
                distanceKm: Math.round(summary.distanceKm * 10) / 10,
            }))
            .sort((a, b) => new Date(b.startDate) - new Date(a.startDate));

        res.json({ events: result });
    } catch (err) {
        console.error("getTyreEventHistory error", err);
        res.status(500).json({ message: "Server error" });
    }
};
