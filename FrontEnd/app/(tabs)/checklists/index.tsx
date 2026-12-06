// Checklists tab: checklists in progress, completed ones, and the team's
// templates (run books, pre-event setup, ...). Started checklists can be
// linked to an event, car or run, and also show on those pages.

import { useCallback, useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { apiFetch } from "../../../assets/api";
import { useAuth } from "../../../context/AuthContext";
import { useCan } from "../../../constants/permissions";
import { globalStyles } from "../../../constants/styles";
import { colors } from "../../../constants/theme";
import {
    ChecklistSummary,
    ChecklistTemplate,
    appliesToLabel,
    checkableCount,
    openTemplate,
} from "../../../constants/checklists";
import { ChecklistRow } from "../../../components/checklists/ChecklistList";
import StartChecklistModal from "../../../components/checklists/StartChecklistModal";
import {
    Badge,
    Button,
    EmptyState,
    ErrorBanner,
    LoadingState,
    PageHeader,
    Panel,
    Screen,
} from "../../../components/ui/kit";

type View_ = "open" | "completed" | "templates";

type LibraryChecklist = {
    key: string;
    name: string;
    category: string;
    appliesTo: ChecklistTemplate["appliesTo"];
    description: string;
    itemCount: number;
    added: boolean;
};

export default function ChecklistsPage() {
    const { token } = useAuth();
    const canManage = useCan("manage");
    const canStart = useCan("trackside");

    const [view, setView] = useState<View_>("open");
    const [checklists, setChecklists] = useState<ChecklistSummary[]>([]);
    const [templates, setTemplates] = useState<ChecklistTemplate[]>([]);
    const [library, setLibrary] = useState<LibraryChecklist[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [error, setError] = useState("");

    const [startTemplateId, setStartTemplateId] = useState<string | null>(null);
    const [showStart, setShowStart] = useState(false);
    const [showLibrary, setShowLibrary] = useState(false);
    const [addingKey, setAddingKey] = useState<string | null>(null);

    const fetchAll = useCallback(async () => {
        if (!token) return;
        const auth = { headers: { Authorization: `Bearer ${token}` } };
        try {
            setError("");
            const [instanceData, templateData, libraryData] = await Promise.all([
                apiFetch("/checklist-instance", auth),
                apiFetch("/checklist-templates", auth),
                apiFetch("/checklist-templates/library", auth),
            ]);
            setChecklists(instanceData.checklistInstances || []);
            setTemplates(templateData.checklistTemplates || []);
            setLibrary(libraryData.checklists || []);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to load checklists");
        } finally {
            setIsLoading(false);
            setIsRefreshing(false);
        }
    }, [token]);

    useFocusEffect(
        useCallback(() => {
            fetchAll();
        }, [fetchAll])
    );

    const open = checklists.filter((checklist) => checklist.status !== "completed");
    const completed = checklists.filter((checklist) => checklist.status === "completed");

    // Templates grouped by category, in name order
    const templateGroups = useMemo(() => {
        const groups = new Map<string, ChecklistTemplate[]>();
        for (const template of templates) {
            const key = template.category || "Other";
            groups.set(key, [...(groups.get(key) || []), template]);
        }
        return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
    }, [templates]);

    function startChecklist(templateId: string | null) {
        setStartTemplateId(templateId);
        setShowStart(true);
    }

    async function addFromLibrary(key: string) {
        try {
            setAddingKey(key);
            const data = await apiFetch("/checklist-templates/from-library", {
                method: "POST",
                headers: { Authorization: `Bearer ${token}` },
                body: JSON.stringify({ key }),
            });
            setShowLibrary(false);
            await fetchAll();
            openTemplate(data.checklistTemplate._id);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Couldn't add the checklist");
        } finally {
            setAddingKey(null);
        }
    }

    const tabs: { value: View_; label: string; count?: number }[] = [
        { value: "open", label: "In progress", count: open.length },
        { value: "completed", label: "Completed", count: completed.length },
        { value: "templates", label: "Templates", count: templates.length },
    ];

    const headerActions = (
        <>
            {view === "templates" && canManage && library.length > 0 ? (
                <Button label="Add from library" icon="library-outline" variant="secondary" onPress={() => setShowLibrary(true)} />
            ) : null}
            {canManage ? (
                <Button
                    label="New template"
                    icon={view === "templates" ? "add" : "document-text-outline"}
                    variant={view === "templates" ? "primary" : "secondary"}
                    onPress={() => openTemplate("new")}
                />
            ) : null}
            {view !== "templates" && canStart ? (
                <Button label="Start checklist" icon="add" onPress={() => startChecklist(null)} />
            ) : null}
        </>
    );

    const shown = view === "open" ? open : completed;

    return (
        <Screen
            refreshing={isRefreshing}
            onRefresh={() => {
                setIsRefreshing(true);
                fetchAll();
            }}
        >
            <PageHeader
                eyebrow="Team"
                title="Checklists"
                subtitle="Run books, pre-event setup and anything else your team checks off."
                actions={canStart || canManage ? headerActions : undefined}
            />

            <View style={styles.segment}>
                {tabs.map((tab) => (
                    <Pressable
                        key={tab.value}
                        onPress={() => setView(tab.value)}
                        style={({ pressed }) => [styles.segmentItem, view === tab.value && styles.segmentItemActive, pressed && styles.pressed]}
                    >
                        <Text style={[styles.segmentText, view === tab.value && styles.segmentTextActive]}>
                            {tab.label}
                            {tab.count ? <Text style={styles.segmentCount}> {tab.count}</Text> : null}
                        </Text>
                    </Pressable>
                ))}
            </View>

            <ErrorBanner message={error} />

            {isLoading ? (
                <LoadingState />
            ) : view === "templates" ? (
                templates.length === 0 ? (
                    <Panel>
                        <EmptyState
                            icon="document-text-outline"
                            title="No templates yet"
                            text={
                                canManage
                                    ? "A template is a checklist your team uses again and again, like a run book or pre-event setup."
                                    : "Ask an engineer or admin to create your team's checklists."
                            }
                            action={canManage ? <Button label="New template" icon="add" size="sm" onPress={() => openTemplate("new")} /> : undefined}
                        />
                    </Panel>
                ) : (
                    templateGroups.map(([category, group]) => (
                        <Panel key={category} title={category} icon="folder-outline">
                            {group.map((template, index) => (
                                <Pressable
                                    key={template._id}
                                    style={({ pressed }) => [styles.templateRow, index === group.length - 1 && styles.rowLast, pressed && styles.pressed]}
                                    onPress={() => openTemplate(template._id)}
                                >
                                    <View style={styles.templateText}>
                                        <Text style={styles.templateName}>{template.name}</Text>
                                        <Text style={styles.templateMeta} numberOfLines={1}>
                                            {checkableCount(template.items)} items · for {appliesToLabel(template.appliesTo).toLowerCase()}
                                            {template.description ? ` · ${template.description}` : ""}
                                        </Text>
                                    </View>
                                    {canStart ? (
                                        <Button label="Start" icon="play" size="sm" variant="secondary" onPress={() => startChecklist(template._id)} />
                                    ) : null}
                                    <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
                                </Pressable>
                            ))}
                        </Panel>
                    ))
                )
            ) : (
                <Panel>
                    {shown.length === 0 ? (
                        <EmptyState
                            icon={view === "open" ? "list-outline" : "checkmark-done-outline"}
                            title={view === "open" ? "Nothing in progress" : "Nothing completed yet"}
                            text={
                                view === "open"
                                    ? templates.length
                                        ? "Start a checklist from one of your templates."
                                        : canManage
                                        ? "Create a template first, then start checklists from it."
                                        : "Your team doesn't have any checklists yet."
                                    : "Checklists move here when every required item is done."
                            }
                            action={
                                view === "open" && canStart && templates.length ? (
                                    <Button label="Start checklist" icon="add" size="sm" onPress={() => startChecklist(null)} />
                                ) : view === "open" && canManage && !templates.length ? (
                                    <Button label="New template" icon="add" size="sm" onPress={() => openTemplate("new")} />
                                ) : undefined
                            }
                        />
                    ) : (
                        shown.map((checklist, index) => (
                            <ChecklistRow key={checklist._id} checklist={checklist} last={index === shown.length - 1} />
                        ))
                    )}
                </Panel>
            )}

            <StartChecklistModal
                visible={showStart}
                onClose={() => setShowStart(false)}
                token={token}
                templateId={startTemplateId}
            />

            {/* Built-in library (only shown once it has checklists in it) */}
            <Modal visible={showLibrary} transparent animationType="fade" onRequestClose={() => setShowLibrary(false)}>
                <View style={globalStyles.modalOverlay}>
                    <View style={[globalStyles.modalCard, styles.modalCard]}>
                        <Text style={globalStyles.modalTitle}>Add from library</Text>
                        <Text style={styles.modalIntro}>Ready-made checklists. Adding one copies it to your team so you can edit it.</Text>
                        <ScrollView>
                            {library.map((checklist) => (
                                <View key={checklist.key} style={styles.templateRow}>
                                    <View style={styles.templateText}>
                                        <Text style={styles.templateName}>{checklist.name}</Text>
                                        <Text style={styles.templateMeta}>
                                            {checklist.category} · {checklist.itemCount} items
                                            {checklist.description ? ` · ${checklist.description}` : ""}
                                        </Text>
                                    </View>
                                    {checklist.added ? <Badge label="Added" tone="live" /> : null}
                                    <Button
                                        label={checklist.added ? "Add again" : "Add"}
                                        size="sm"
                                        variant="secondary"
                                        loading={addingKey === checklist.key}
                                        onPress={() => addFromLibrary(checklist.key)}
                                    />
                                </View>
                            ))}
                        </ScrollView>
                        <View style={styles.modalActions}>
                            <Button label="Done" variant="secondary" onPress={() => setShowLibrary(false)} />
                        </View>
                    </View>
                </View>
            </Modal>
        </Screen>
    );
}

const styles = StyleSheet.create({
    pressed: {
        opacity: 0.75,
    },

    segment: {
        flexDirection: "row",
        alignSelf: "flex-start",
        backgroundColor: colors.backgroundDeep,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.borderDark,
        padding: 4,
        gap: 4,
        flexWrap: "wrap",
    },

    segmentItem: {
        paddingVertical: 8,
        paddingHorizontal: 14,
        borderRadius: 9,
    },

    segmentItemActive: {
        backgroundColor: colors.primarySoft,
    },

    segmentText: {
        color: colors.textMuted,
        fontSize: 14,
        fontWeight: "700",
    },

    segmentTextActive: {
        color: colors.primaryLight,
    },

    segmentCount: {
        fontWeight: "600",
        opacity: 0.8,
    },

    templateRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: colors.borderDark,
    },

    rowLast: {
        borderBottomWidth: 0,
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

    modalCard: {
        maxHeight: "90%",
    },

    modalIntro: {
        color: colors.textMuted,
        fontSize: 14,
        marginTop: -4,
    },

    modalActions: {
        flexDirection: "row",
        justifyContent: "flex-end",
        gap: 10,
    },
});
