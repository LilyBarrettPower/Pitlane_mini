// Choose what a checklist is linked to: an event, then a car (at that event,
// or any car), then one of that car's runs. Linking a run also links its
// event and car on the server, so the checklist shows on all three pages.

import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { apiFetch } from "../../assets/api";
import { colors } from "../../constants/theme";
import { AppliesTo, LinkSelection } from "../../constants/checklists";

type Option = { value: string; label: string; meta?: string };

type VehicleLike = { _id: string; name?: string; racingNumber?: string; make?: string; model?: string };

function vehicleLabel(vehicle?: VehicleLike | null) {
    if (!vehicle) return "Unknown car";
    const number = vehicle.racingNumber ? `#${vehicle.racingNumber} ` : "";
    const name = vehicle.name || `${vehicle.make || ""} ${vehicle.model || ""}`.trim();
    return `${number}${name || "Unnamed car"}`;
}

function formatDate(value?: string) {
    return value ? new Date(value).toLocaleDateString("en-NZ", { day: "numeric", month: "short", year: "numeric" }) : "";
}

// A field that opens a list of options underneath it
function SelectField({
    label,
    placeholder,
    options,
    value,
    onChange,
    required,
    disabled,
    disabledText,
    allowNone = true,
}: {
    label: string;
    placeholder: string;
    options: Option[];
    value: string | null;
    onChange: (value: string | null) => void;
    required?: boolean;
    disabled?: boolean;
    disabledText?: string;
    allowNone?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const selected = options.find((option) => option.value === value);

    return (
        <View style={styles.field}>
            <Text style={styles.label}>
                {label}
                {required ? <Text style={styles.required}> (required)</Text> : null}
            </Text>

            <Pressable
                disabled={disabled}
                onPress={() => setOpen((isOpen) => !isOpen)}
                style={({ pressed }) => [styles.select, disabled && styles.selectDisabled, pressed && styles.pressed]}
                accessibilityLabel={`Choose ${label.toLowerCase()}`}
            >
                <View style={styles.selectText}>
                    <Text style={[styles.selectValue, !selected && styles.placeholder]} numberOfLines={1}>
                        {disabled ? disabledText || placeholder : selected?.label || placeholder}
                    </Text>
                    {selected?.meta && !disabled ? <Text style={styles.selectMeta}>{selected.meta}</Text> : null}
                </View>
                {!disabled ? (
                    <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.textMuted} />
                ) : null}
            </Pressable>

            {open && !disabled ? (
                <ScrollView style={styles.options} nestedScrollEnabled>
                    {allowNone ? (
                        <Pressable
                            style={({ pressed }) => [styles.option, pressed && styles.pressed]}
                            onPress={() => {
                                onChange(null);
                                setOpen(false);
                            }}
                        >
                            <Text style={styles.optionNone}>None</Text>
                        </Pressable>
                    ) : null}

                    {options.length === 0 ? <Text style={styles.optionEmpty}>Nothing to choose from yet</Text> : null}

                    {options.map((option) => (
                        <Pressable
                            key={option.value}
                            style={({ pressed }) => [
                                styles.option,
                                option.value === value && styles.optionSelected,
                                pressed && styles.pressed,
                            ]}
                            onPress={() => {
                                onChange(option.value);
                                setOpen(false);
                            }}
                        >
                            <View style={styles.selectText}>
                                <Text style={styles.optionLabel}>{option.label}</Text>
                                {option.meta ? <Text style={styles.selectMeta}>{option.meta}</Text> : null}
                            </View>
                            {option.value === value ? (
                                <Ionicons name="checkmark" size={18} color={colors.primaryLight} />
                            ) : null}
                        </Pressable>
                    ))}
                </ScrollView>
            ) : null}
        </View>
    );
}

export default function LinkPicker({
    token,
    value,
    onChange,
    appliesTo,
}: {
    token: string | null;
    value: LinkSelection;
    onChange: (value: LinkSelection) => void;
    appliesTo: AppliesTo;
}) {
    const [events, setEvents] = useState<Option[]>([]);
    const [vehicles, setVehicles] = useState<Option[]>([]);
    // Cars at the chosen event: vehicleId -> eventVehicleId (needed to list runs)
    const [eventVehicleIds, setEventVehicleIds] = useState<Record<string, string>>({});
    const [runs, setRuns] = useState<Option[]>([]);
    const [error, setError] = useState("");

    const auth = { headers: { Authorization: `Bearer ${token}` } };

    useEffect(() => {
        if (!token) return;
        apiFetch("/events", auth)
            .then((data) => {
                // Most recent first - that's usually the one you want
                const sorted = [...(data.events || [])].sort(
                    (a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime()
                );
                setEvents(sorted.map((event) => ({ value: event._id, label: event.name, meta: formatDate(event.startDate) })));
            })
            .catch((err) => setError(err.message));
    }, [token]);

    // Cars: the ones entered in the event, or every car when no event is chosen
    useEffect(() => {
        if (!token) return;

        if (value.eventId) {
            apiFetch(`/event-vehicles/vehicle/${value.eventId}`, auth)
                .then((data) => {
                    const assignments = (data.assignments || []).filter((assignment: any) => assignment.vehicleId);
                    setVehicles(
                        assignments.map((assignment: any) => ({
                            value: assignment.vehicleId._id,
                            label: vehicleLabel(assignment.vehicleId),
                        }))
                    );
                    setEventVehicleIds(
                        Object.fromEntries(assignments.map((assignment: any) => [assignment.vehicleId._id, assignment._id]))
                    );
                })
                .catch((err) => setError(err.message));
        } else {
            setEventVehicleIds({});
            apiFetch("/vehicles", auth)
                .then((data) =>
                    setVehicles((data.vehicles || []).map((vehicle: VehicleLike) => ({ value: vehicle._id, label: vehicleLabel(vehicle) })))
                )
                .catch((err) => setError(err.message));
        }
    }, [token, value.eventId]);

    const eventVehicleId = value.vehicleId ? eventVehicleIds[value.vehicleId] : undefined;

    useEffect(() => {
        if (!token || !eventVehicleId) {
            setRuns([]);
            return;
        }
        apiFetch(`/runs?eventVehicleId=${eventVehicleId}`, auth)
            .then((data) =>
                setRuns(
                    (data.runs || []).map((run: any) => ({
                        value: run._id,
                        label: run.name || "Unnamed run",
                        meta: run.outTime ? new Date(run.outTime).toLocaleTimeString("en-NZ", { hour: "numeric", minute: "2-digit" }) : undefined,
                    }))
                )
            )
            .catch((err) => setError(err.message));
    }, [token, eventVehicleId]);

    // When the list of cars changes, drop a chosen car that's no longer in it
    useEffect(() => {
        if (value.vehicleId && vehicles.length && !vehicles.some((vehicle) => vehicle.value === value.vehicleId)) {
            onChange({ ...value, vehicleId: null, runId: null });
        }
    }, [vehicles]);

    const runDisabledText = useMemo(() => {
        if (!value.eventId) return "Choose an event first";
        if (!value.vehicleId) return "Choose a car first";
        return "";
    }, [value.eventId, value.vehicleId]);

    return (
        <View style={styles.wrap}>
            <SelectField
                label="Event"
                placeholder="No event"
                options={events}
                value={value.eventId}
                required={appliesTo === "event" || appliesTo === "run"}
                onChange={(eventId) => onChange({ eventId, vehicleId: value.vehicleId, runId: null })}
            />

            <SelectField
                label="Car"
                placeholder={value.eventId ? "No car" : "No car (any car)"}
                options={vehicles}
                value={value.vehicleId}
                required={appliesTo === "vehicle" || appliesTo === "run"}
                onChange={(vehicleId) => onChange({ ...value, vehicleId, runId: null })}
            />

            <SelectField
                label="Run"
                placeholder="No run"
                options={runs}
                value={value.runId}
                required={appliesTo === "run"}
                disabled={!!runDisabledText}
                disabledText={runDisabledText}
                onChange={(runId) => onChange({ ...value, runId })}
            />

            {error ? <Text style={styles.error}>{error}</Text> : null}
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: {
        gap: 12,
    },

    field: {
        gap: 6,
    },

    label: {
        color: colors.textSecondary,
        fontSize: 13,
        fontWeight: "700",
    },

    required: {
        color: colors.textMuted,
        fontWeight: "500",
    },

    select: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        backgroundColor: colors.background,
        borderWidth: 1,
        borderColor: colors.borderDark,
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 11,
    },

    selectDisabled: {
        opacity: 0.55,
    },

    selectText: {
        flex: 1,
        gap: 1,
    },

    selectValue: {
        color: colors.textPrimary,
        fontSize: 15,
        fontWeight: "600",
    },

    placeholder: {
        color: colors.textMuted,
        fontWeight: "500",
    },

    selectMeta: {
        color: colors.textMuted,
        fontSize: 12,
    },

    options: {
        maxHeight: 220,
        backgroundColor: colors.backgroundDeep,
        borderWidth: 1,
        borderColor: colors.borderDark,
        borderRadius: 12,
    },

    option: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderBottomColor: colors.borderDark,
    },

    optionSelected: {
        backgroundColor: colors.primarySoft,
    },

    optionLabel: {
        color: colors.textPrimary,
        fontSize: 14,
        fontWeight: "600",
    },

    optionNone: {
        color: colors.textMuted,
        fontSize: 14,
        fontStyle: "italic",
    },

    optionEmpty: {
        color: colors.textMuted,
        fontSize: 13,
        padding: 14,
    },

    pressed: {
        opacity: 0.75,
    },

    error: {
        color: colors.error,
        fontSize: 13,
    },
});
