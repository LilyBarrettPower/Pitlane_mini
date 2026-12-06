const LapTime = require("../models/LapTimes");
const Run = require("../models/Run");
const pickFields = require("../utils/pickFields");

async function recalculateRun(runId, organisationId) {
    const laps = await LapTime.find({
        runId,
        organisationId,
        isActive: true,
    }).sort({ lapNumber: 1 });

    const run = await Run.findOne({
        _id: runId,
        organisationId,
        isActive: true,
    });

    if (!run) return;

    run.lapsDone = laps.length;

    if (laps.length > 0) {
        const lapTimes = laps.map((lap) => lap.lapTimeS);
        const totalLapTime = lapTimes.reduce((sum, time) => sum + time, 0);

        run.bestLapS = Math.min(...lapTimes);
        run.averageLapS = totalLapTime / laps.length;
    } else {
        run.bestLapS = undefined;
        run.averageLapS = 0;
    }

    const fuelLaps = laps.filter(
        (lap) => lap.fuelRemaining !== undefined && lap.fuelRemaining !== null
    );

    if (fuelLaps.length > 0 && run.fuelStart !== undefined && run.fuelStart !== null) {
        let previousFuel = run.fuelStart;
        let totalFuelUsed = 0;
        let validFuelLapCount = 0;

        fuelLaps.forEach((lap) => {
            const fuelBurnThisLap = previousFuel - lap.fuelRemaining;

            if (fuelBurnThisLap >= 0) {
                totalFuelUsed += fuelBurnThisLap;
                validFuelLapCount += 1;
                previousFuel = lap.fuelRemaining;
            }
        });

        run.fuelUsed = totalFuelUsed;
        run.fuelPerLap = 
            validFuelLapCount > 0 ? totalFuelUsed / validFuelLapCount : 0;
    } else {
        run.fuelUsed = 0;
        run.fuelPerLap = 0;
    }

    await run.save();

}

// Create lap time

exports.createLapTime = async (req, res) => {
    try {
        const organisationId = req.user.organisationId;

        const {
            runId,
            lapNumber,
            lapTimeS,
            fuelRemaining,
            trackStatus,
            isInLap,
            isOutLap,
            notes,
        } = req.body;

        if (!runId || lapNumber == null || lapTimeS == null) {
            return res.status(400).json({
                message: "runId, lapNumber and lapTimeS are required",
            });
        }

        const run = await Run.findOne({
            _id: runId,
            organisationId,
            isActive: true,
        });

        if (!run) {
            return res.status(404).json({message: "Run not found"});
        }

        const lapTime = await LapTime.create({
            organisationId,
            runId,
            lapNumber,
            lapTimeS,
            fuelRemaining: fuelRemaining ?? undefined,
            trackStatus: trackStatus || "Green",
            isInLap: isInLap || false,
            isOutLap: isOutLap || false,
            notes: notes || "",
        });

        await recalculateRun(runId, organisationId);
        res.status(201).json({ lapTime });
    } catch (err) {
        console.error("create lap time error", err);

        if (err.code === 11000) {
            return res.status(409).json({
                message: "Lap number already exists for this run",
            });
        }

        res.status(500).json({message: "Server error"});
    }
};

// Get lap times for a run

exports.getLapTimes = async (req, res) => {
    try {
        const organisationId = req.user.organisationId;
        const {runId} = req.query;

        const filter = {
            organisationId,
            isActive: true,
        };

        if (runId) {
            filter.runId = runId;
        }

        const lapTimes = await LapTime.find(filter).sort({ lapNumber: 1 });

        res.json({ lapTimes });
    } catch (err) {
        console.error("getLapTimes Error", err);
        res.status(500).json({message: "Server error"});
    }
};

// Get lap time by ID
exports.getLapTimeById = async (req, res) => {
    try {
        const organisationId = req.user.organisationId;
        const {id} = req.params;

        const lapTime = await LapTime.findOne({
            _id: id,
            organisationId,
        });

        if (!lapTime) {
            return res.status(404).json({message: "Lap time not found"});
        }

        res.json({ lapTime });
    } catch (err) {
        console.error("Get lap time by Id error", err);
        res.status(500).json({ message: "Server Error" });
    }
};

// Update lap times
exports.updateLapTime = async (req, res) => {
    try {
        const organisationId = req.user.organisationId;
        const { id } = req.params;

        const lapTime = await LapTime.findOneAndUpdate(
            {_id: id, organisationId, isActive: true},
            // Not runId - a lap can't be moved to another run
            pickFields(req.body, [
                "lapNumber",
                "lapTimeS",
                "fuelRemaining",
                "trackStatus",
                "isInLap",
                "isOutLap",
                "notes",
            ]),
            {new: true, runValidators: true}
        );

        if (!lapTime) {
            return res.status(404).json({message: "Lap time not found"});
        }

        await recalculateRun(lapTime.runId, organisationId);
        res.json({ lapTime });
    } catch (err) {
        console.error("Update lap time error", err);
        res.status(500).json({message: "Server error"});
    }
};

// Archive lap time

exports.archiveLapTime = async (req, res) => {
    try {
        const organisationId = req.user.organisationId;
        const { id } = req.params;

        const lapTime = await LapTime.findOneAndUpdate(
            {_id: id, organisationId},
            {isActive: false},
            {new: true}
        );

        if (!lapTime) {
            return res.status(404).json({ message: "Lap time not found"});
        }

        await recalculateRun(lapTime.runId, organisationId);

        res.json({ message: "Lap time archived", lapTime});
    } catch (err) {
        console.error("Archive lap time error", err);
        res.status(500).json({ message: "Server Error" });
    }
};

//  Unarchive lap time 

exports.unarchiveLapTime = async (req, res) => {
    try {
        const organisationId = req.user.organisationId;
        const { id } = req.params;

        const lapTime = await LapTime.findOneAndUpdate(
            {_id: id, organisationId},
            {isActive: true},
            {new: true}
        );

        if (!lapTime) {
            return res.status(404).json({ message: "Lap time not found" });
        }

        await recalculateRun(lapTime.runId, organisationId);

        res.json({ message: "Lap time unarchived", lapTime});
    } catch (err) {
        console.error("UnarchiveLapTime Error", err);
        res.status(500).json({ message: "Server Error"});
    }
};
