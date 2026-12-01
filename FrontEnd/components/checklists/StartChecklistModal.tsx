// "Start checklist": pick one of the team's checklists, name it, choose what
// it's linked to, then open it. Pages pass `preset` to pre-fill the links
// (e.g. the run page passes the run).

import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { usePathname } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { apiFetch } from "../../assets/api";
import { useCan } from "../../constants/permissions";
import { globalStyles } from "../../constants/styles";
import { colors } from "../../constants/theme";
import {
    ChecklistInstance,
    ChecklistTemplate,
    EMPTY_LINKS,
    LinkSelection,
    appliesToLabel,
    checkableCount,
    openChecklist,
    openTemplate,
} from "../../constants/checklists";
import { Badge, Button, EmptyState, ErrorBanner, LoadingState } from "../ui/kit";
import LinkPicker from "./LinkPicker";

export default function StartChecklistModal({
    visible,
    onClose,
    token,
    preset,
    templateId,
    onStarted,
}: {
    visible: boolean;
    onClose: () => void;
    token: string | null;
    preset?: Partial<LinkSelection>;
    // Skip straight to the second step with this checklist chosen
    templateId?: string | null;
    // Defaults to opening the new checklist
    onStarted?: (checklist: ChecklistInstance) => void;
}) {
    const canManage = useCan("manage");
    const pathname = usePathname();

    const [templates, setTemplates] = useState<ChecklistTemplate[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [selected, setSelected] = useState<ChecklistTemplate | null>(null);
    const [name, setName] = useState("");
    const [links, setLinks] = useState<LinkSelection>(EMPTY_LINKS);
    const [error, setError] = useState("");
    const [isStarting, setIsStarting] = useState(false);

    useEffect(() => {
        if (!visible || !token) return;

        setSelected(null);
        setError("");
        setLinks({ ...EMPTY_LINKS, ...preset });
        setIsLoading(true);

        apiFetch("/checklist-templates", { headers: { Authorization: `Bearer ${token}` } })
            .then((data) => {
                const list: ChecklistTemplate[] = data.checklistTemplates || [];
                setTemplates(list);
                const chosen = templateId ? list.find((template) => template._id === templateId) : null;
                if (chosen) choose(chosen);
            })
            .catch((err) => setError(err.message))
            .finally(() => setIsLoading(false));
    }, [visible, token, templateId]);

    function choose(template: ChecklistTemplate) {
        setSelected(template);
        setName(template.name);
        setError("");
    }

    async function handleStart() {
        if (!selected) return;

        try {
            setIsStarting(true);
            setError("");

            const data = await apiFetch("/checklist-instance/from-template", {
                method: "POST",
                headers: { Authorization: `Bearer ${token}` },
                body: JSON.stringify({ checklistTemplateId: selected._id, name: name.trim(), ...links }),
            });

            onClose();
            if (onStarted) onStarted(data.checklistInstance);
            else openChecklist(data.checklistInstance._id, pathname);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Couldn't start the checklist");
        } finally {
            setIsStarting(false);
        }
    }

    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
            <View style={globalStyles.modalOverlay}>
                <View style={[globalStyles.modalCard, styles.card]}>
                    <Text style={globalStyles.modalTitle}>{selected ? "Start checklist" : "Choose a checklist"}</Text>

                    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
                        {isLoading ? (
                            <LoadingState />
                        ) : !selected ? (
                            templates.length === 0 ? (
                                <EmptyState
                                    icon="checkbox-outline"
                                    title="No checklists yet"
                                    text={
                                        canManage
                                            ? "Create your team's first checklist, e.g. a run book or pre-event setup."
                                            : "Ask an engineer or admin to create your team's checklists."
                                    }
                                    action={
                                        canManage ? (
                                            <Button
                                                label="Create checklist"
                                                icon="add"
                                                size="sm"
                                                onPress={() => {
                                                    onClose();
                                                    openTemplate("new");
                                                }}
                                            />
                                        ) : undefined
                                    }
                                />
                            ) : (
                                templates.map((template) => (
                                    <Pressable
                                        key={template._id}
                                        style={({ pressed }) => [styles.templateRow, pressed && styles.pressed]}
                                        onPress={() => choose(template)}
                                    >
                                        <View style={styles.templateText}>
                                            <Text style={styles.templateName}>{template.name}</Text>
                                            <Text style={styles.templateMeta}>
                                                {template.category} · {checkableCount(template.items)} items
                                            </Text>
                                        </View>
                                        <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                                    </Pressable>
                                ))
                            )
                        ) : (
                            <>
                                <View style={styles.chosen}>
                                    <View style={styles.templateText}>
                                        <Text style={styles.templateName}>{selected.name}</Text>
                                        <Text style={styles.templateMeta}>
                                            {checkableCount(selected.items)} items · for {appliesToLabel(selected.appliesTo).toLowerCase()}
                                        </Text>
                                    </View>
                                    {!templateId ? (
                                        <Button label="Change" size="sm" variant="ghost" onPress={() => setSelected(null)} />
                                    ) : (
                                        <Badge label={selected.category} />
                                    )}
                                </View>

                                <View>
                                    <Text style={globalStyles.label}>Name</Text>
                                    <TextInput
                                        style={globalStyles.input}
                                        value={name}
                                        onChangeText={setName}
                                        placeholder={selected.name}
                                        placeholderTextColor={colors.textMuted}
                                        maxLength={120}
                                    />
                                </View>

                                <Text style={styles.sectionLabel}>LINK TO</Text>
                                <LinkPicker token={token} value={links} onChange={setLinks} appliesTo={selected.appliesTo} />
                            </>
                        )}
                    </ScrollView>

                    <ErrorBanner message={error} />

                    <View style={styles.actions}>
                        <Button label="Cancel" variant="secondary" onPress={onClose} disabled={isStarting} />
                        {selected ? <Button label="Start" icon="play" onPress={handleStart} loading={isStarting} /> : null}
                    </View>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    card: {
        maxHeight: "90%",
    },

    body: {
        gap: 12,
    },

    templateRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: colors.borderDark,
    },

    chosen: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        padding: 14,
        borderRadius: 12,
        backgroundColor: colors.background,
        borderWidth: 1,
        borderColor: colors.borderDark,
    },

    templateText: {
        flex: 1,
        gap: 2,
    },

    templateName: {
        color: colors.textPrimary,
        fontSize: 15,
        fontWeight: "700",
    },

    templateMeta: {
        color: colors.textMuted,
        fontSize: 13,
    },

    sectionLabel: {
        color: colors.textMuted,
        fontSize: 11,
        fontWeight: "800",
        letterSpacing: 1.1,
        marginTop: 4,
    },

    pressed: {
        opacity: 0.75,
    },

    actions: {
        flexDirection: "row",
        justifyContent: "flex-end",
        gap: 10,
    },
});
