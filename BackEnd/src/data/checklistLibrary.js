// Built-in library of ready-made checklists. Teams copy one into their own
// checklists (Checklists > Templates > Add from library) and edit it there.
//
// Empty for now. To add one:
// {
//     key: "run-book-basic",          // unique, never change - links a team's copy to the library
//     name: "Run book",
//     category: "Run book",
//     appliesTo: "run",               // event | vehicle | run | general
//     description: "Checks before every session",
//     items: [
//         { type: "section", label: "Before going out" },
//         { type: "check", label: "Wheel nuts torqued", isRequired: true },
//         { type: "answer", label: "Fuel added", unit: "L" },
//         { type: "passfail", label: "Brake pedal feel" },
//     ],
// },

const CHECKLIST_LIBRARY = [];

function findLibraryChecklist(key) {
    return CHECKLIST_LIBRARY.find((checklist) => checklist.key === key) || null;
}

module.exports = { CHECKLIST_LIBRARY, findLibraryChecklist };
