// Filling in a checklist: tap items to tick them, enter answers, mark
// pass / fail. Every tick records who and when. The checklist completes
// itself when every required item is done.

import { useCallback, useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { apiFetch } from "../../../assets/api";
import { useAuth } from "../../../context/AuthContext";
import { useCan } from "../../../constants/permissions";
import { globalStyles } from "../../../constants/styles";
import { colors } from "../../../constants/theme";
import {
    ChecklistInstance,
    ChecklistItem,
    EMPTY_LINKS,
    LinkSelection,
    appliesToLabel,
    formatDateTime,
    linkSummary,
} from "../../../constants/checklists";
import { ProgressBar } from "../../../components/checklists/ChecklistList";
import LinkPicker from "../../../components/checklists/LinkPicker";
import { Badge, Button, ErrorBanner, IconName, LoadingState, PageHeader, Panel, Screen } from "../../../components/ui/kit";

// Recalculate progress locally so ticks feel instant
function withProgress(checklist: ChecklistInstance): ChecklistInstance {
    const checkable = checklist.items.filter((item) => item.type !== "section");
    return {
        ...checklist,
        progress: {
            done: checkable.filter((item) => item.done).length,
            total: checkable.length,
            failed: checkable.filter((item) => item.result === "fail").length,
        },
    };
}

export default function ChecklistPage() {
    const { instanceId, from } = useLocalSearchParams<{ instanceId: string; from?: string }>();
    const { token, user } = useAuth();
    const canTick = useCan("trackside");
    const canRemove = useCan("manage");

    const [checklist, setChecklist] = useState<ChecklistInstance | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState("");
    const [error, setError] = useState("");
    const [savingIds, setSavingIds] = useState<Record<string, boolean>>({});
    // Answers being typed, saved when the box loses focus
    const [drafts, setDrafts] = useState<Record<string, string>>({});
    const [hideDone, setHideDone] = useState(false);

    const [showEdit, setShowEdit] = useState(false);
    const [editName, setEditName] = useState("");
    const [editLinks, setEditLinks] = useState<LinkSelection>(EMPTY_LINKS);
    const [editError, setEditError] = useState("");
    const [isSavingEdit, setIsSavingEdit] = useState(false);
    const [confirmRemove, setConfirmRemove] = useState(false);
    const [isRemoving, setIsRemoving] = useState(false);

    const auth = { Authorization: `Bearer ${token}` };

    function applyServer(next: ChecklistInstance) {
        setChecklist(next);
        setDrafts((current) => {
            const updated = { ...current };
            for (const item of next.items) if (item.type === "answer" && updated[item._id] === undefined) updated[item._id] = item.answer;
            return updated;
        });
    }

    const fetchChecklist = useCallback(async () => {
        if (!token || !instanceId) return;
        try {
            const data = await apiFetch(`/checklist-instance/${instanceId}`, { headers: { Authorization: `Bearer ${token}` } });
            setDrafts({});
            applyServer(data.checklistInstance);
            setLoadError("");
        } catch (err) {
            setLoadError(err instanceof Error ? err.message : "Failed to load checklist");
        } finally {
            setIsLoading(false);
        }
    }, [token, instanceId]);

    useEffect(() => {
        setIsLoading(true);
        setChecklist(null);
        setConfirmRemove(false);
    }, [instanceId]);

    useFocusEffect(
        useCallback(() => {
            fetchChecklist();
        }, [fetchChecklist])
    );

    async function saveItem(item: ChecklistItem, body: Record<string, unknown>, optimistic: Partial<ChecklistItem>) {
        if (!checklist) return;
        const before = checklist;

        // Show the change straight away
        const nowDone = optimistic.done ?? item.done;
        setChecklist(
            withProgress({
                ...checklist,
                items: checklist.items.map((current) =>
                    current._id === item._id
                        ? {
                              ...current,
                              ...optimistic,
                              doneBy: nowDone ? { _id: user?.id || "", name: user?.name || user?.email || "You" } : null,
                              doneAt: nowDone ? new Date().toISOString() : null,
                          }
                        : current
                ),
            })
        );

        try {
            setError("");
            setSavingIds((current) => ({ ...current, [item._id]: true }));
            const data = await apiFetch(`/checklist-instance/${checklist._id}/items/${item._id}`, {
                method: "PATCH",
                headers: auth,
                body: JSON.stringify(body),
            });
            applyServer(data.checklistInstance);
        } catch (err) {
            setChecklist(before);
            setError(err instanceof Error ? err.message : "Couldn't save that - try again");
        } finally {
            setSavingIds((current) => ({ ...current, [item._id]: false }));
        }
    }

    function toggleCheck(item: ChecklistItem) {
        saveItem(item, { done: !item.done }, { done: !item.done });
    }

    function setResult(item: ChecklistItem, result: "pass" | "fail") {
        const next = item.result === result ? null : result; // tap again to clear
        saveItem(item, { result: next }, { result: next, done: next !== null });
    }

    function saveAnswer(item: ChecklistItem) {
        const answer = (drafts[item._id] ?? "").trim();
        if (answer === item.answer) return;
        saveItem(item, { answer }, { answer, done: answer !== "" });
    }

    function openEdit() {
        if (!checklist) return;
        setEditName(checklist.name);
        setEditLinks({
            eventId: checklist.event?._id || null,
            vehicleId: checklist.vehicle?._id || null,
            runId: checklist.run?._id || null,
        });
        setEditError("");
        setShowEdit(true);
    }

    async function handleSaveEdit() {
        if (!checklist) return;
        if (!editName.trim()) {
            setEditError("Checklist name is required");
            return;
        }
        try {
            setIsSavingEdit(true);
            setEditError("");
            const data = await apiFetch(`/checklist-instance/${checklist._id}`, {
                method: "PATCH",
                headers: auth,
                body: JSON.stringify({ name: editName.trim(), ...editLinks }),
            });
            applyServer(data.checklistInstance);
            setShowEdit(false);
        } catch (err) {
            setEditError(err instanceof Error ? err.message : "Failed to save");
        } finally {
            setIsSavingEdit(false);
        }
    }

    async function handleRemove() {
        if (!checklist) return;
        try {
            setIsRemoving(true);
            await apiFetch(`/checklist-instance/${checklist._id}`, { method: "DELETE", headers: auth });
            goBack();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to remove checklist");
            setIsRemoving(false);
        }
    }

    function goBack() {
        router.navigate((from ? String(from) : "/checklists") as any);
    }
    const backLabel = from ? "Back" : "Checklists";

    if (isLoading || loadError || !checklist) {
        return (
            <Screen>
                <PageHeader title="Checklist" onBack={goBack} backLabel={backLabel} />
                {loadError ? <ErrorBanner message={loadError} /> : <LoadingState />}
            </Screen>
        );
    }

    const complete = checklist.status === "completed";
    const { done, total, failed } = checklist.progress;
    const requiredLeft = checklist.items.filter((item) => item.type !== "section" && item.isRequired && !item.done).length;

    // Hide sections whose items are all hidden
    const visibleItems = checklist.items.filter((item, index) => {
        if (!hideDone) return true;
        if (item.type !== "section") return !item.done;
        for (let next = index + 1; next < checklist.items.length && checklist.items[next].type !== "section"; next++) {
            if (!checklist.items[next].done) return true;
        }
        return false;
    });

    const linkRows: { icon: IconName; label: string; value: string; onPress: () => void }[] = [];
    if (checklist.event) {
        const eventId = checklist.event._id;
        linkRows.push({
            icon: "calendar-outline",
            label: "Event",
            value: checklist.event.name,
            onPress: () => router.push({ pathname: "/events/[id]" as any, params: { id: eventId } }),
        });
    }
    if (checklist.vehicle) {
        const vehicleId = checklist.vehicle._id;
        linkRows.push({
            icon: "car-sport-outline",
            label: "Car",
            value: checklist.vehicle.label,
            onPress: () => router.push({ pathname: "/vehicles/[id]" as any, params: { id: vehicleId } }),
        });
    }
    if (checklist.run && checklist.event) {
        const path = `/events/${checklist.event._id}/vehicles/${checklist.run.eventVehicleId}/runs/${checklist.run._id}`;
        linkRows.push({ icon: "speedometer-outline", label: "Run", value: checklist.run.name, onPress: () => router.push(path as any) });
    }

    return (
        <Screen>
            <PageHeader
                eyebrow={`Checklist · ${checklist.category}`}
                title={checklist.name}
                subtitle={linkSummary(checklist) || undefined}
                onBack={goBack}
                backLabel={backLabel}
                actions={canTick ? <Button label="Edit" icon="create-outline" variant="secondary" onPress={openEdit} /> : undefined}
            />

            {/* Progress */}
            <Panel style={complete ? styles.completePanel : undefined}>
                <View style={styles.progressHeader}>
                    <View style={styles.flex}>
                        <Text style={styles.progressBig}>
                            {done}
                            <Text style={styles.progressOf}> / {total} done</Text>
                        </Text>
                        <Text style={styles.progressMeta}>
                            {complete
                                ? `Completed ${formatDateTime(checklist.completedAt)}${checklist.completedBy ? ` by ${checklist.completedBy.name}` : ""}`
                                : requiredLeft
                                ? `${requiredLeft} required ${requiredLeft === 1 ? "item" : "items"} left`
                                : "Optional items left"}
                        </Text>
                    </View>
                    <View style={styles.badges}>
                        {failed ? <Badge label={`${failed} failed`} tone="severe" /> : null}
                        <Badge label={complete ? "Completed" : "In progress"} tone={complete ? "live" : "primary"} />
                    </View>
                </View>
                <ProgressBar done={done} total={total} complete={complete} />
                <Text style={styles.startedMeta}>
                    Started {formatDateTime(checklist.createdAt)}
                    {checklist.startedBy ? ` by ${checklist.startedBy.name}` : ""}
                </Text>
            </Panel>

            <ErrorBanner message={error} />

            {/* Items */}
            <Panel
                title="Items"
                icon="list-outline"
                actionLabel={done > 0 ? (hideDone ? "Show done" : "Hide done") : undefined}
                onAction={() => setHideDone((value) => !value)}
            >
                {visibleItems.length === 0 ? <Text style={styles.allDone}>Everything is done.</Text> : null}

                {visibleItems.map((item, index) => {
                    if (item.type === "section") {
                        return (
                            <Text key={item._id} style={[styles.section, index > 0 && styles.sectionSpaced]}>
                                {item.label.toUpperCase()}
                            </Text>
                        );
                    }

                    const saving = !!savingIds[item._id];
                    const who = item.done && item.doneBy ? `${item.doneBy.name} · ${formatDateTime(item.doneAt)}` : "";

                    const labelBlock = (
                        <View style={styles.flex}>
                            <Text style={[styles.itemLabel, item.done && item.type === "check" && styles.itemLabelDone]}>
                                {item.label}
                                {!item.isRequired ? <Text style={styles.optional}>  Optional</Text> : null}
                            </Text>
                            {item.notes ? <Text style={styles.itemNotes}>{item.notes}</Text> : null}
                            {who ? <Text style={styles.itemWho}>{who}</Text> : null}
                        </View>
                    );

                    if (item.type === "check") {
                        return (
                            <Pressable
                                key={item._id}
                                disabled={!canTick || saving}
                                onPress={() => toggleCheck(item)}
                                style={({ pressed }) => [styles.itemRow, pressed && styles.pressed]}
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked: item.done }}
                            >
                                <View style={[styles.checkbox, item.done && styles.checkboxDone]}>
                                    {item.done ? <Ionicons name="checkmark" size={18} color="#ffffff" /> : null}
                                </View>
                                {labelBlock}
                            </Pressable>
                        );
                    }

                    if (item.type === "answer") {
                        return (
                            <View key={item._id} style={styles.itemRow}>
                                <View style={[styles.checkbox, item.done && styles.checkboxDone]}>
                                    {item.done ? <Ionicons name="checkmark" size={18} color="#ffffff" /> : null}
                                </View>
                                <View style={styles.answerBlock}>
                                    {labelBlock}
                                    <View style={styles.answerRow}>
                                        <TextInput
                                            style={[globalStyles.input, styles.answerInput]}
                                            value={drafts[item._id] ?? item.answer}
                                            onChangeText={(text) => setDrafts((current) => ({ ...current, [item._id]: text }))}
                                            onBlur={() => saveAnswer(item)}
                                            onSubmitEditing={() => saveAnswer(item)}
                                            placeholder={canTick ? "Enter value" : "—"}
                                            placeholderTextColor={colors.textMuted}
                                            editable={canTick}
                                            maxLength={500}
                                            returnKeyType="done"
                                        />
                                        {item.unit ? <Text style={styles.unit}>{item.unit}</Text> : null}
                                    </View>
                                </View>
                            </View>
                        );
                    }

                    // Pass / fail
                    return (
                        <View key={item._id} style={styles.itemRow}>
                            <View
                                style={[
                                    styles.checkbox,
                                    item.result === "pass" && styles.checkboxDone,
                                    item.result === "fail" && styles.checkboxFail,
                                ]}
                            >
                                {item.result ? (
                                    <Ionicons name={item.result === "pass" ? "checkmark" : "close"} size={18} color="#ffffff" />
                                ) : null}
                            </View>
                            {labelBlock}
                            <View style={styles.passFail}>
                                {(["pass", "fail"] as const).map((result) => (
                                    <Pressable
                                        key={result}
                                        disabled={!canTick || saving}
                                        onPress={() => setResult(item, result)}
                                        style={({ pressed }) => [
                                            styles.passFailButton,
                                            item.result === result && (result === "pass" ? styles.passSelected : styles.failSelected),
                                            pressed && styles.pressed,
                                        ]}
                                    >
                                        <Text
                                            style={[
                                                styles.passFailText,
                                                item.result === result && styles.passFailTextSelected,
                                            ]}
                                        >
                                            {result === "pass" ? "Pass" : "Fail"}
                                        </Text>
                                    </Pressable>
                                ))}
                            </View>
                        </View>
                    );
                })}
            </Panel>

            {canRemove ? (
                <View style={styles.removeRow}>
                    {confirmRemove ? (
                        <>
                            <Text style={styles.confirmText}>Remove this checklist?</Text>
                            <Button label="Cancel" size="sm" variant="secondary" onPress={() => setConfirmRemove(false)} />
                            <Button label="Remove" size="sm" variant="danger" loading={isRemoving} onPress={handleRemove} />
                        </>
                    ) : (
                        <Button label="Remove checklist" icon="trash-outline" variant="ghost" onPress={() => setConfirmRemove(true)} />
                    )}
                </View>
            ) : null}

            {/* Linked to */}
            {linkRows.length ? (
                <Panel title="Linked to" icon="link-outline">
                    {linkRows.map((row, index) => (
                        <Pressable
                            key={row.label}
                            onPress={row.onPress}
                            style={({ pressed }) => [styles.linkRow, index === linkRows.length - 1 && styles.linkRowLast, pressed && styles.pressed]}
                        >
                            <Ionicons name={row.icon} size={18} color={colors.textMuted} />
                            <Text style={styles.linkLabel}>{row.label}</Text>
                            <Text style={styles.linkValue} numberOfLines={1}>{row.value}</Text>
                            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                        </Pressable>
                    ))}
                </Panel>
            ) : null}

            {/* Rename / change links */}
            <Modal visible={showEdit} transparent animationType="fade" onRequestClose={() => setShowEdit(false)}>
                <View style={globalStyles.modalOverlay}>
                    <View style={[globalStyles.modalCard, styles.modalCard]}>
                        <Text style={globalStyles.modalTitle}>Edit checklist</Text>
                        <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
                            <View>
                                <Text style={globalStyles.label}>Name</Text>
                                <TextInput
                                    style={globalStyles.input}
                                    value={editName}
                                    onChangeText={setEditName}
                                    maxLength={120}
                                />
                            </View>
                            <Text style={styles.modalSection}>LINK TO</Text>
                            {checklist.appliesTo !== "general" ? (
                                <Text style={styles.modalHint}>This checklist must be linked to {appliesToLabel(checklist.appliesTo).toLowerCase()}.</Text>
                            ) : null}
                            <LinkPicker token={token} value={editLinks} onChange={setEditLinks} appliesTo={checklist.appliesTo} />
                        </ScrollView>
                        <ErrorBanner message={editError} />
                        <View style={styles.modalActions}>
                            <Button label="Cancel" variant="secondary" onPress={() => setShowEdit(false)} disabled={isSavingEdit} />
                            <Button label="Save" onPress={handleSaveEdit} loading={isSavingEdit} />
                        </View>
                    </View>
                </View>
            </Modal>
        </Screen>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },

    pressed: { opacity: 0.75 },

    completePanel: {
        borderColor: "rgba(34, 197, 94, 0.4)",
    },

    progressHeader: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 12,
        marginBottom: 12,
    },

    progressBig: {
        color: colors.textPrimary,
        fontSize: 30,
        fontWeight: "800",
        fontVariant: ["tabular-nums"],
    },

    progressOf: {
        color: colors.textMuted,
        fontSize: 16,
        fontWeight: "600",
    },

    progressMeta: {
        color: colors.textSecondary,
        fontSize: 14,
        marginTop: 2,
    },

    badges: {
        alignItems: "flex-end",
        gap: 6,
    },

    startedMeta: {
        color: colors.textMuted,
        fontSize: 12,
        marginTop: 10,
    },

    allDone: {
        color: colors.textMuted,
        fontSize: 14,
        paddingVertical: 8,
    },

    section: {
        color: colors.primaryLight,
        fontSize: 12,
        fontWeight: "800",
        letterSpacing: 1.1,
        paddingBottom: 4,
    },

    sectionSpaced: {
        marginTop: 18,
    },

    itemRow: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 12,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: colors.borderDark,
    },

    checkbox: {
        width: 28,
        height: 28,
        borderRadius: 8,
        borderWidth: 2,
        borderColor: colors.border,
        alignItems: "center",
        justifyContent: "center",
    },

    checkboxDone: {
        backgroundColor: colors.live,
        borderColor: colors.live,
    },

    checkboxFail: {
        backgroundColor: colors.severe,
        borderColor: colors.severe,
    },

    itemLabel: {
        color: colors.textPrimary,
        fontSize: 16,
        fontWeight: "600",
        lineHeight: 22,
    },

    itemLabelDone: {
        color: colors.textMuted,
    },

    optional: {
        color: colors.textMuted,
        fontSize: 12,
        fontWeight: "600",
    },

    itemNotes: {
        color: colors.textMuted,
        fontSize: 13,
        marginTop: 2,
    },

    itemWho: {
        color: colors.success,
        fontSize: 12,
        marginTop: 4,
    },

    answerBlock: {
        flex: 1,
        gap: 8,
    },

    answerRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
    },

    answerInput: {
        flex: 1,
        maxWidth: 260,
        paddingVertical: 9,
    },

    unit: {
        color: colors.textSecondary,
        fontSize: 14,
        fontWeight: "700",
    },

    passFail: {
        flexDirection: "row",
        gap: 6,
    },

    passFailButton: {
        paddingVertical: 8,
        paddingHorizontal: 14,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colors.borderDark,
        backgroundColor: colors.background,
    },

    passSelected: {
        backgroundColor: colors.live,
        borderColor: colors.live,
    },

    failSelected: {
        backgroundColor: colors.severe,
        borderColor: colors.severe,
    },

    passFailText: {
        color: colors.textSecondary,
        fontSize: 14,
        fontWeight: "700",
    },

    passFailTextSelected: {
        color: "#ffffff",
    },

    removeRow: {
        flexDirection: "row",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 8,
    },

    confirmText: {
        color: colors.textSecondary,
        fontSize: 14,
    },

    linkRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: colors.borderDark,
    },

    linkRowLast: {
        borderBottomWidth: 0,
    },

    linkLabel: {
        color: colors.textMuted,
        fontSize: 13,
        fontWeight: "700",
        width: 50,
    },

    linkValue: {
        flex: 1,
        color: colors.textPrimary,
        fontSize: 15,
        fontWeight: "600",
    },

    modalCard: {
        maxHeight: "90%",
    },

    modalBody: {
        gap: 12,
    },

    modalSection: {
        color: colors.textMuted,
        fontSize: 11,
        fontWeight: "800",
        letterSpacing: 1.1,
        marginTop: 4,
    },

    modalHint: {
        color: colors.textMuted,
        fontSize: 13,
        marginTop: -6,
    },

    modalActions: {
        flexDirection: "row",
        justifyContent: "flex-end",
        gap: 10,
    },
});
