// Create or edit a checklist template: name, category, what it's for, and
// its items (tick boxes, answers, pass/fail, section headings).
// "/checklists/templates/new" creates one. People who can't manage
// checklists see a read-only preview.

import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { apiFetch } from "../../../../assets/api";
import { useAuth } from "../../../../context/AuthContext";
import { useCan } from "../../../../constants/permissions";
import { globalStyles } from "../../../../constants/styles";
import { colors } from "../../../../constants/theme";
import {
    APPLIES_TO_OPTIONS,
    AppliesTo,
    CHECKLIST_CATEGORIES,
    ChecklistItemType,
    ChecklistTemplate,
    ITEM_TYPE_OPTIONS,
    appliesToLabel,
    checkableCount,
    openTemplate,
} from "../../../../constants/checklists";
import StartChecklistModal from "../../../../components/checklists/StartChecklistModal";
import {
    Badge,
    Button,
    ErrorBanner,
    IconName,
    LoadingState,
    PageHeader,
    Panel,
    Screen,
} from "../../../../components/ui/kit";

type EditItem = {
    key: string;
    type: ChecklistItemType;
    label: string;
    notes: string;
    unit: string;
    isRequired: boolean;
    showNotes: boolean;
};

const TYPE_ICONS: Record<ChecklistItemType, IconName> = {
    check: "checkbox-outline",
    answer: "create-outline",
    passfail: "thumbs-up-outline",
    section: "reorder-four-outline",
};

let keyCounter = 0;
const newKey = () => `item-${Date.now()}-${keyCounter++}`;

function newItem(type: ChecklistItemType = "check"): EditItem {
    return { key: newKey(), type, label: "", notes: "", unit: "", isRequired: type !== "section", showNotes: false };
}

export default function ChecklistTemplatePage() {
    const { templateId } = useLocalSearchParams<{ templateId: string }>();
    const isNew = templateId === "new";
    const { token } = useAuth();
    const canManage = useCan("manage");
    const canStart = useCan("trackside");

    const [isLoading, setIsLoading] = useState(!isNew);
    const [loadError, setLoadError] = useState("");
    const [name, setName] = useState("");
    const [category, setCategory] = useState("Run book");
    const [customCategory, setCustomCategory] = useState(false);
    const [appliesTo, setAppliesTo] = useState<AppliesTo>("general");
    const [description, setDescription] = useState("");
    const [items, setItems] = useState<EditItem[]>([newItem()]);
    const [formError, setFormError] = useState("");
    const [isSaving, setIsSaving] = useState(false);
    const [savedMessage, setSavedMessage] = useState("");
    const [confirmRemove, setConfirmRemove] = useState(false);
    const [showStart, setShowStart] = useState(false);
    const [focusKey, setFocusKey] = useState<string | null>(null);
    const inputs = useRef<Record<string, TextInput | null>>({});

    function load(template: ChecklistTemplate) {
        setName(template.name);
        setCategory(template.category || "Other");
        setCustomCategory(!CHECKLIST_CATEGORIES.includes(template.category || "Other"));
        setAppliesTo(template.appliesTo || "general");
        setDescription(template.description || "");
        setItems(
            template.items.map((item) => ({
                key: item._id || newKey(),
                type: item.type || "check",
                label: item.label,
                notes: item.notes || "",
                unit: item.unit || "",
                isRequired: item.isRequired,
                showNotes: !!item.notes,
            }))
        );
    }

    useEffect(() => {
        setFormError("");
        setSavedMessage("");
        setConfirmRemove(false);

        if (isNew) {
            setName("");
            setCategory("Run book");
            setCustomCategory(false);
            setAppliesTo("general");
            setDescription("");
            setItems([newItem()]);
            setIsLoading(false);
            return;
        }

        if (!token || !templateId) return;
        setIsLoading(true);
        apiFetch(`/checklist-templates/${templateId}`, { headers: { Authorization: `Bearer ${token}` } })
            .then((data) => {
                load(data.checklistTemplate);
                setLoadError("");
            })
            .catch((err) => setLoadError(err.message))
            .finally(() => setIsLoading(false));
    }, [token, templateId]);

    // Put the cursor in an item that was just added
    useEffect(() => {
        if (focusKey) {
            inputs.current[focusKey]?.focus();
            setFocusKey(null);
        }
    }, [focusKey, items]);

    function updateItem(key: string, changes: Partial<EditItem>) {
        setItems((current) => current.map((item) => (item.key === key ? { ...item, ...changes } : item)));
        setSavedMessage("");
    }

    function addItem(type: ChecklistItemType) {
        const item = newItem(type);
        setItems((current) => [...current, item]);
        setFocusKey(item.key);
    }

    function moveItem(index: number, direction: -1 | 1) {
        setItems((current) => {
            const target = index + direction;
            if (target < 0 || target >= current.length) return current;
            const next = [...current];
            [next[index], next[target]] = [next[target], next[index]];
            return next;
        });
    }

    function removeItem(key: string) {
        setItems((current) => current.filter((item) => item.key !== key));
    }

    async function handleSave() {
        if (!name.trim()) {
            setFormError("Give the checklist a name");
            return;
        }
        // Drop items left completely empty, e.g. the blank one a new checklist starts with
        const filled = items.filter((item) => item.label.trim());
        if (!filled.some((item) => item.type !== "section")) {
            setFormError("Add at least one item to tick");
            return;
        }

        try {
            setIsSaving(true);
            setFormError("");

            const body = JSON.stringify({
                name: name.trim(),
                category: category.trim() || "Other",
                appliesTo,
                description: description.trim(),
                items: filled.map((item) => ({
                    type: item.type,
                    label: item.label.trim(),
                    notes: item.notes.trim(),
                    unit: item.unit.trim(),
                    isRequired: item.isRequired,
                })),
            });

            const data = await apiFetch(isNew ? "/checklist-templates" : `/checklist-templates/${templateId}`, {
                method: isNew ? "POST" : "PATCH",
                headers: { Authorization: `Bearer ${token}` },
                body,
            });

            if (isNew) {
                router.replace({ pathname: "/checklists/templates/[templateId]" as any, params: { templateId: data.checklistTemplate._id } });
            } else {
                load(data.checklistTemplate);
                setSavedMessage("Saved. Checklists already started keep their original items.");
            }
        } catch (err) {
            setFormError(err instanceof Error ? err.message : "Failed to save checklist");
        } finally {
            setIsSaving(false);
        }
    }

    async function handleDuplicate() {
        try {
            setIsSaving(true);
            const data = await apiFetch(`/checklist-templates/${templateId}/duplicate`, {
                method: "POST",
                headers: { Authorization: `Bearer ${token}` },
            });
            openTemplate(data.checklistTemplate._id);
        } catch (err) {
            setFormError(err instanceof Error ? err.message : "Failed to copy checklist");
        } finally {
            setIsSaving(false);
        }
    }

    async function handleRemove() {
        try {
            setIsSaving(true);
            await apiFetch(`/checklist-templates/${templateId}`, {
                method: "DELETE",
                headers: { Authorization: `Bearer ${token}` },
            });
            router.navigate("/checklists" as any);
        } catch (err) {
            setFormError(err instanceof Error ? err.message : "Failed to remove checklist");
            setIsSaving(false);
        }
    }

    const goBack = () => router.navigate("/checklists" as any);

    if (isLoading) {
        return (
            <Screen>
                <PageHeader title="Checklist" onBack={goBack} backLabel="Checklists" />
                <LoadingState />
            </Screen>
        );
    }

    if (loadError) {
        return (
            <Screen>
                <PageHeader title="Checklist" onBack={goBack} backLabel="Checklists" />
                <ErrorBanner message={loadError} />
            </Screen>
        );
    }

    // ---------- Read-only preview for people who can't edit ----------
    if (!canManage) {
        return (
            <Screen>
                <PageHeader
                    eyebrow={`Template · ${category}`}
                    title={name}
                    subtitle={description || `${checkableCount(items)} items · for ${appliesToLabel(appliesTo).toLowerCase()}`}
                    onBack={goBack}
                    backLabel="Checklists"
                    actions={canStart ? <Button label="Start checklist" icon="play" onPress={() => setShowStart(true)} /> : undefined}
                />
                <Panel>
                    {items.map((item, index) =>
                        item.type === "section" ? (
                            <Text key={item.key} style={[styles.previewSection, index > 0 && styles.previewSectionSpaced]}>
                                {item.label.toUpperCase()}
                            </Text>
                        ) : (
                            <View key={item.key} style={styles.previewRow}>
                                <Ionicons name={TYPE_ICONS[item.type]} size={18} color={colors.textMuted} />
                                <View style={styles.flex}>
                                    <Text style={styles.previewLabel}>
                                        {item.label}
                                        {item.unit ? <Text style={styles.previewMeta}> ({item.unit})</Text> : null}
                                    </Text>
                                    {item.notes ? <Text style={styles.previewMeta}>{item.notes}</Text> : null}
                                </View>
                                {!item.isRequired ? <Badge label="Optional" /> : null}
                            </View>
                        )
                    )}
                </Panel>
                <StartChecklistModal visible={showStart} onClose={() => setShowStart(false)} token={token} templateId={String(templateId)} />
            </Screen>
        );
    }

    // ---------- Editor ----------
    return (
        <Screen>
            <PageHeader
                eyebrow={isNew ? "New template" : "Template"}
                title={isNew ? "New checklist" : name || "Checklist"}
                onBack={goBack}
                backLabel="Checklists"
                actions={
                    !isNew ? (
                        <>
                            {canStart ? <Button label="Start" icon="play" variant="secondary" onPress={() => setShowStart(true)} /> : null}
                            <Button label="Duplicate" icon="copy-outline" variant="secondary" onPress={handleDuplicate} disabled={isSaving} />
                        </>
                    ) : undefined
                }
            />

            <Panel title="Details" icon="document-text-outline">
                <View style={styles.form}>
                    <View>
                        <Text style={globalStyles.label}>Name</Text>
                        <TextInput
                            style={globalStyles.input}
                            value={name}
                            onChangeText={setName}
                            placeholder="e.g. Pre-event setup"
                            placeholderTextColor={colors.textMuted}
                            maxLength={120}
                        />
                    </View>

                    <View>
                        <Text style={globalStyles.label}>Category</Text>
                        <View style={styles.chips}>
                            {CHECKLIST_CATEGORIES.map((option) => (
                                <Chip
                                    key={option}
                                    label={option}
                                    selected={!customCategory && category === option}
                                    onPress={() => {
                                        setCategory(option);
                                        setCustomCategory(false);
                                    }}
                                />
                            ))}
                            <Chip
                                label="Custom…"
                                selected={customCategory}
                                onPress={() => {
                                    setCustomCategory(true);
                                    if (CHECKLIST_CATEGORIES.includes(category)) setCategory("");
                                }}
                            />
                        </View>
                        {customCategory ? (
                            <TextInput
                                style={[globalStyles.input, styles.spaced]}
                                value={category}
                                onChangeText={setCategory}
                                placeholder="Category name"
                                placeholderTextColor={colors.textMuted}
                                maxLength={40}
                                autoFocus
                            />
                        ) : null}
                    </View>

                    <View>
                        <Text style={globalStyles.label}>What is it for?</Text>
                        <View style={styles.appliesGrid}>
                            {APPLIES_TO_OPTIONS.map((option) => (
                                <Pressable
                                    key={option.value}
                                    onPress={() => setAppliesTo(option.value)}
                                    style={({ pressed }) => [
                                        styles.appliesOption,
                                        appliesTo === option.value && styles.appliesOptionSelected,
                                        pressed && styles.pressed,
                                    ]}
                                >
                                    <Text style={[styles.appliesLabel, appliesTo === option.value && styles.appliesLabelSelected]}>
                                        {option.label}
                                    </Text>
                                    <Text style={styles.appliesDescription}>{option.description}</Text>
                                </Pressable>
                            ))}
                        </View>
                        <Text style={styles.hint}>
                            {appliesTo === "general"
                                ? "It can still be linked to an event, car or run when it's started."
                                : `It must be linked to ${appliesToLabel(appliesTo).toLowerCase()} when it's started, and shows on that page.`}
                        </Text>
                    </View>

                    <View>
                        <Text style={globalStyles.label}>Description</Text>
                        <TextInput
                            style={[globalStyles.input, styles.multiline]}
                            value={description}
                            onChangeText={setDescription}
                            placeholder="Optional - when to use it"
                            placeholderTextColor={colors.textMuted}
                            multiline
                            maxLength={1000}
                        />
                    </View>
                </View>
            </Panel>

            <Panel title={`Items (${checkableCount(items.filter((item) => item.label.trim()))})`} icon="list-outline">
                <View style={styles.items}>
                    {items.map((item, index) => (
                        <View key={item.key} style={[styles.itemCard, item.type === "section" && styles.sectionCard]}>
                            <View style={styles.itemTop}>
                                <Ionicons
                                    name={TYPE_ICONS[item.type]}
                                    size={18}
                                    color={item.type === "section" ? colors.primaryLight : colors.textMuted}
                                />
                                <TextInput
                                    ref={(input) => {
                                        inputs.current[item.key] = input;
                                    }}
                                    style={[styles.itemInput, item.type === "section" && styles.sectionInput]}
                                    value={item.label}
                                    onChangeText={(label) => updateItem(item.key, { label })}
                                    placeholder={item.type === "section" ? "Section heading, e.g. Brakes" : "What needs checking?"}
                                    placeholderTextColor={colors.textMuted}
                                    maxLength={200}
                                    returnKeyType="next"
                                    blurOnSubmit={false}
                                    onSubmitEditing={() => {
                                        // Enter on the last item adds another
                                        if (index === items.length - 1 && item.label.trim()) addItem("check");
                                        else if (items[index + 1]) inputs.current[items[index + 1].key]?.focus();
                                    }}
                                />
                                <IconButton icon="arrow-up" label="Move up" disabled={index === 0} onPress={() => moveItem(index, -1)} />
                                <IconButton
                                    icon="arrow-down"
                                    label="Move down"
                                    disabled={index === items.length - 1}
                                    onPress={() => moveItem(index, 1)}
                                />
                                <IconButton icon="close" label="Remove item" onPress={() => removeItem(item.key)} />
                            </View>

                            {item.type !== "section" ? (
                                <>
                                    <View style={styles.itemOptions}>
                                        {ITEM_TYPE_OPTIONS.filter((option) => option.value !== "section").map((option) => (
                                            <Chip
                                                key={option.value}
                                                small
                                                label={option.label}
                                                selected={item.type === option.value}
                                                onPress={() => updateItem(item.key, { type: option.value })}
                                            />
                                        ))}

                                        <View style={styles.requiredToggle}>
                                            <Switch
                                                value={item.isRequired}
                                                onValueChange={(isRequired) => updateItem(item.key, { isRequired })}
                                                trackColor={{ true: colors.primary, false: colors.borderDark }}
                                                thumbColor="#ffffff"
                                            />
                                            <Text style={styles.requiredText}>{item.isRequired ? "Required" : "Optional"}</Text>
                                        </View>

                                        {!item.showNotes ? (
                                            <Pressable onPress={() => updateItem(item.key, { showNotes: true })} hitSlop={6}>
                                                <Text style={styles.addNotes}>+ Instructions</Text>
                                            </Pressable>
                                        ) : null}
                                    </View>

                                    {item.type === "answer" ? (
                                        <View style={styles.unitRow}>
                                            <Text style={styles.unitLabel}>Unit</Text>
                                            <TextInput
                                                style={[globalStyles.input, styles.unitInput]}
                                                value={item.unit}
                                                onChangeText={(unit) => updateItem(item.key, { unit })}
                                                placeholder="e.g. L, psi, mm"
                                                placeholderTextColor={colors.textMuted}
                                                maxLength={20}
                                            />
                                        </View>
                                    ) : null}

                                    {item.showNotes ? (
                                        <TextInput
                                            style={[globalStyles.input, styles.notesInput]}
                                            value={item.notes}
                                            onChangeText={(notes) => updateItem(item.key, { notes })}
                                            placeholder="Instructions shown under the item, e.g. torque to 120 Nm"
                                            placeholderTextColor={colors.textMuted}
                                            multiline
                                            maxLength={1000}
                                        />
                                    ) : null}
                                </>
                            ) : null}
                        </View>
                    ))}
                </View>

                <View style={styles.addRow}>
                    <Button label="Add item" icon="add" size="sm" variant="secondary" onPress={() => addItem("check")} />
                    <Button label="Add section" icon="reorder-four-outline" size="sm" variant="secondary" onPress={() => addItem("section")} />
                </View>
            </Panel>

            <ErrorBanner message={formError} />
            {savedMessage ? <Text style={styles.saved}>{savedMessage}</Text> : null}

            <View style={styles.footer}>
                {!isNew ? (
                    confirmRemove ? (
                        <View style={styles.confirmRow}>
                            <Text style={styles.confirmText}>Remove this template? Checklists already started are kept.</Text>
                            <Button label="Cancel" size="sm" variant="secondary" onPress={() => setConfirmRemove(false)} />
                            <Button label="Remove" size="sm" variant="danger" loading={isSaving} onPress={handleRemove} />
                        </View>
                    ) : (
                        <Button label="Remove" icon="trash-outline" variant="ghost" onPress={() => setConfirmRemove(true)} />
                    )
                ) : (
                    <View />
                )}

                {!confirmRemove ? (
                    <View style={styles.footerActions}>
                        <Button label="Cancel" variant="secondary" onPress={goBack} disabled={isSaving} />
                        <Button label={isNew ? "Create checklist" : "Save"} onPress={handleSave} loading={isSaving} />
                    </View>
                ) : null}
            </View>

            {!isNew ? (
                <StartChecklistModal visible={showStart} onClose={() => setShowStart(false)} token={token} templateId={String(templateId)} />
            ) : null}
        </Screen>
    );
}

function Chip({ label, selected, onPress, small }: { label: string; selected: boolean; onPress: () => void; small?: boolean }) {
    return (
        <Pressable
            onPress={onPress}
            style={({ pressed }) => [styles.chip, small && styles.chipSmall, selected && styles.chipSelected, pressed && styles.pressed]}
        >
            <Text style={[styles.chipText, small && styles.chipTextSmall, selected && styles.chipTextSelected]}>{label}</Text>
        </Pressable>
    );
}

function IconButton({ icon, label, onPress, disabled }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean }) {
    return (
        <Pressable
            onPress={onPress}
            disabled={disabled}
            hitSlop={4}
            accessibilityLabel={label}
            style={({ pressed }) => [styles.iconButton, disabled && styles.iconButtonDisabled, pressed && styles.pressed]}
        >
            <Ionicons name={icon} size={16} color={colors.textMuted} />
        </Pressable>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },

    pressed: { opacity: 0.75 },

    form: { gap: 16 },

    spaced: { marginTop: 8 },

    multiline: {
        minHeight: 70,
        textAlignVertical: "top",
    },

    hint: {
        color: colors.textMuted,
        fontSize: 12,
        marginTop: 6,
    },

    chips: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 8,
    },

    chip: {
        paddingVertical: 7,
        paddingHorizontal: 12,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: colors.borderDark,
        backgroundColor: colors.background,
    },

    chipSmall: {
        paddingVertical: 5,
        paddingHorizontal: 10,
    },

    chipSelected: {
        backgroundColor: colors.primarySoft,
        borderColor: colors.primary,
    },

    chipText: {
        color: colors.textSecondary,
        fontSize: 13,
        fontWeight: "600",
    },

    chipTextSmall: {
        fontSize: 12,
    },

    chipTextSelected: {
        color: colors.primaryLight,
    },

    appliesGrid: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 8,
    },

    appliesOption: {
        flexGrow: 1,
        flexBasis: 150,
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.borderDark,
        backgroundColor: colors.background,
        gap: 2,
    },

    appliesOptionSelected: {
        borderColor: colors.primary,
        backgroundColor: colors.primarySoft,
    },

    appliesLabel: {
        color: colors.textPrimary,
        fontSize: 14,
        fontWeight: "700",
    },

    appliesLabelSelected: {
        color: colors.primaryLight,
    },

    appliesDescription: {
        color: colors.textMuted,
        fontSize: 12,
    },

    items: {
        gap: 8,
    },

    itemCard: {
        backgroundColor: colors.background,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.borderDark,
        padding: 10,
        gap: 8,
    },

    sectionCard: {
        backgroundColor: colors.backgroundDeep,
        borderColor: colors.primarySoft,
        marginTop: 6,
    },

    itemTop: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
    },

    itemInput: {
        flex: 1,
        color: colors.textPrimary,
        fontSize: 15,
        paddingVertical: 6,
        paddingHorizontal: 6,
        minWidth: 0,
    },

    sectionInput: {
        fontWeight: "800",
        fontSize: 15,
        letterSpacing: 0.3,
    },

    itemOptions: {
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 8,
        paddingLeft: 24,
    },

    requiredToggle: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        marginLeft: 4,
    },

    requiredText: {
        color: colors.textSecondary,
        fontSize: 12,
        fontWeight: "600",
    },

    addNotes: {
        color: colors.primaryLight,
        fontSize: 12,
        fontWeight: "700",
    },

    unitRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingLeft: 24,
    },

    unitLabel: {
        color: colors.textMuted,
        fontSize: 12,
        fontWeight: "700",
    },

    unitInput: {
        width: 140,
        paddingVertical: 7,
        fontSize: 14,
    },

    notesInput: {
        marginLeft: 24,
        fontSize: 13,
        paddingVertical: 8,
        minHeight: 40,
    },

    iconButton: {
        width: 30,
        height: 30,
        borderRadius: 15,
        alignItems: "center",
        justifyContent: "center",
    },

    iconButtonDisabled: {
        opacity: 0.3,
    },

    addRow: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 8,
        marginTop: 12,
    },

    saved: {
        color: colors.success,
        fontSize: 14,
    },

    footer: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 10,
    },

    footerActions: {
        flexDirection: "row",
        gap: 10,
    },

    confirmRow: {
        flexDirection: "row",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 8,
        flexShrink: 1,
    },

    confirmText: {
        color: colors.textSecondary,
        fontSize: 14,
    },

    previewSection: {
        color: colors.primaryLight,
        fontSize: 12,
        fontWeight: "800",
        letterSpacing: 1.1,
        marginBottom: 4,
    },

    previewSectionSpaced: {
        marginTop: 14,
    },

    previewRow: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: 10,
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderBottomColor: colors.borderDark,
    },

    previewLabel: {
        color: colors.textPrimary,
        fontSize: 15,
        fontWeight: "600",
    },

    previewMeta: {
        color: colors.textMuted,
        fontSize: 13,
        fontWeight: "400",
    },
});
