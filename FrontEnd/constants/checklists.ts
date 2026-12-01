// Checklist types, labels and small helpers shared by the Checklists tab,
// the checklist page and the "Checklists" cards on event / car / run pages.

import { router } from "expo-router";

export type ChecklistItemType = "section" | "check" | "answer" | "passfail";
export type AppliesTo = "event" | "vehicle" | "run" | "general";

export type TemplateItem = {
    _id?: string;
    type: ChecklistItemType;
    label: string;
    notes?: string;
    unit?: string;
    isRequired: boolean;
};

export type ChecklistTemplate = {
    _id: string;
    name: string;
    category: string;
    appliesTo: AppliesTo;
    description: string;
    items: TemplateItem[];
    updatedAt?: string;
};

export type Person = { _id: string; name: string } | null;

export type ChecklistLinks = {
    event: { _id: string; name: string; startDate?: string } | null;
    vehicle: { _id: string; label: string } | null;
    run: { _id: string; name: string; eventVehicleId: string } | null;
};

export type ChecklistSummary = ChecklistLinks & {
    _id: string;
    name: string;
    category: string;
    appliesTo: AppliesTo;
    status: "open" | "completed";
    checklistTemplateId?: string | null;
    progress: { done: number; total: number; failed: number };
    startedBy: Person;
    completedBy: Person;
    completedAt: string | null;
    createdAt: string;
    updatedAt: string;
};

export type ChecklistItem = {
    _id: string;
    type: ChecklistItemType;
    label: string;
    notes: string;
    unit: string;
    isRequired: boolean;
    done: boolean;
    answer: string;
    result: "pass" | "fail" | null;
    doneAt: string | null;
    doneBy: Person;
};

export type ChecklistInstance = ChecklistSummary & { items: ChecklistItem[] };

// What to link a checklist to when it's started
export type LinkSelection = {
    eventId: string | null;
    vehicleId: string | null;
    runId: string | null;
};

export const EMPTY_LINKS: LinkSelection = { eventId: null, vehicleId: null, runId: null };

// Suggested categories - teams can type their own
export const CHECKLIST_CATEGORIES = ["Run book", "Pre-event", "Post-event", "Scrutineering", "Transport", "Maintenance", "Other"];

export const APPLIES_TO_OPTIONS: { value: AppliesTo; label: string; description: string }[] = [
    { value: "general", label: "Anything", description: "Link it to an event, car or run if you like" },
    { value: "event", label: "An event", description: "e.g. pre-event setup, pack-up" },
    { value: "vehicle", label: "A car", description: "e.g. scrutineering, servicing" },
    { value: "run", label: "A run", description: "e.g. run book before each session" },
];

export const ITEM_TYPE_OPTIONS: { value: ChecklistItemType; label: string; description: string }[] = [
    { value: "check", label: "Tick box", description: "Tap to tick it off" },
    { value: "answer", label: "Answer", description: "Enter a value, e.g. fuel added" },
    { value: "passfail", label: "Pass / Fail", description: "Mark it pass or fail" },
    { value: "section", label: "Section heading", description: "Groups the items below it" },
];

export function appliesToLabel(appliesTo: AppliesTo) {
    return APPLIES_TO_OPTIONS.find((option) => option.value === appliesTo)?.label || "Anything";
}

export function checkableCount(items: { type: ChecklistItemType }[]) {
    return items.filter((item) => item.type !== "section").length;
}

// "Round 1 · #7 Car · FP1"
export function linkSummary(links: ChecklistLinks) {
    return [links.event?.name, links.vehicle?.label, links.run?.name].filter(Boolean).join(" · ");
}

export function progressPercent(progress: { done: number; total: number }) {
    return progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
}

export function formatDateTime(value?: string | null) {
    if (!value) return "";
    const date = new Date(value);
    return `${date.toLocaleDateString("en-NZ", { day: "numeric", month: "short" })} ${date.toLocaleTimeString("en-NZ", {
        hour: "numeric",
        minute: "2-digit",
    })}`;
}

// `from` is the page to go back to (e.g. the run page it was opened from)
export function openChecklist(id: string, from?: string) {
    const params: Record<string, string> = { instanceId: id };
    if (from && !from.startsWith("/checklists")) params.from = from;
    router.push({ pathname: "/checklists/[instanceId]" as any, params });
}

export function openTemplate(id: string | "new") {
    router.push({ pathname: "/checklists/templates/[templateId]" as any, params: { templateId: id } });
}
