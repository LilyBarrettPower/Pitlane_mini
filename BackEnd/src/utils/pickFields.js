// Copies only the listed fields from a request body, so update endpoints
// can't be used to change fields they weren't meant to (organisationId,
// isActive, calculated totals, links to other records, ...).
//
// const updates = pickFields(req.body, ["name", "notes"]);

function pickFields(body, fields) {
    const picked = {};
    if (!body || typeof body !== "object") return picked;

    for (const field of fields) {
        if (body[field] !== undefined) picked[field] = body[field];
    }

    return picked;
}

module.exports = pickFields;
