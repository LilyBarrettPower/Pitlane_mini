// A started checklist as a row (name, links, progress), and the "Checklists"
// card shown on event, car and run pages.

import { useCallback, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useFocusEffect, usePathname } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import { apiFetch } from "../../assets/api";
import { useCan } from "../../constants/permissions";
import { colors } from "../../constants/theme";
import {
    ChecklistSummary,
    LinkSelection,
    formatDateTime,
    openChecklist,
    progressPercent,
} from "../../constants/checklists";
import { Badge, Button, EmptyState, ErrorBanner, LoadingState, Panel } from "../ui/kit";
import StartChecklistModal from "./StartChecklistModal";

type LinkKind = "event" | "vehicle" | "run";

export function ProgressBar({ done, total, complete }: { done: number; total: number; complete?: boolean }) {
    const percent = progressPercent({ done, total });
    return (
        <View style={styles.progressTrack}>
            <View
                style={[
                    styles.progressFill,
                    { width: `${percent}%` },
                    complete && styles.progressComplete,
                ]}
            />
        </View>
    );
}

export function ChecklistRow({
    checklist,
    hideLinks = [],
    last,
}: {
    checklist: ChecklistSummary;
    // Links not worth repeating, e.g. the event on the event's own page
    hideLinks?: LinkKind[];
    last?: boolean;
}) {
    const pathname = usePathname();
    const complete = checklist.status === "completed";
    const links = [
        !hideLinks.includes("event") ? checklist.event?.name : null,
        !hideLinks.includes("vehicle") ? checklist.vehicle?.label : null,
        !hideLinks.includes("run") ? checklist.run?.name : null,
    ].filter(Boolean);

    const meta = complete
        ? `Completed ${formatDateTime(checklist.completedAt)}${checklist.completedBy ? ` by ${checklist.completedBy.name}` : ""}`
        : `Started ${formatDateTime(checklist.createdAt)}${checklist.startedBy ? ` by ${checklist.startedBy.name}` : ""}`;

    return (
        <Pressable
            style={({ pressed }) => [styles.row, last && styles.rowLast, pressed && styles.pressed]}
            onPress={() => openChecklist(checklist._id, pathname)}
        >
            <View style={[styles.statusIcon, complete && styles.statusIconDone]}>
                <Ionicons
                    name={complete ? "checkmark" : "list"}
                    size={16}
                    color={complete ? colors.live : colors.primaryLight}
                />
            </View>

            <View style={styles.rowText}>
                <View style={styles.rowTitleLine}>
                    <Text style={styles.rowTitle} numberOfLines={1}>{checklist.name}</Text>
                    {checklist.progress.failed ? (
                        <Badge label={`${checklist.progress.failed} failed`} tone="severe" />
                    ) : null}
                </View>
                {links.length ? <Text style={styles.rowLinks} numberOfLines={1}>{links.join(" · ")}</Text> : null}
                <View style={styles.progressLine}>
                    <ProgressBar done={checklist.progress.done} total={checklist.progress.total} complete={complete} />
                    <Text style={styles.progressText}>
                        {checklist.progress.done}/{checklist.progress.total}
                    </Text>
                </View>
                <Text style={styles.rowMeta} numberOfLines={1}>{meta}</Text>
            </View>

            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </Pressable>
    );
}

// The "Checklists" card on event / car / run pages: lists checklists linked
// to this page and lets trackside users start one, pre-linked to it.
export function LinkedChecklistsPanel({
    token,
    filter,
    preset,
    hideLinks,
    emptyText = "No checklists linked yet.",
}: {
    token: string | null;
    filter: Partial<LinkSelection>;
    preset?: Partial<LinkSelection>;
    hideLinks?: LinkKind[];
    emptyText?: string;
}) {
    const canStart = useCan("trackside");

    const [checklists, setChecklists] = useState<ChecklistSummary[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState("");
    const [showStart, setShowStart] = useState(false);
    const [showAllDone, setShowAllDone] = useState(false);

    const query = Object.entries(filter)
        .filter(([, value]) => value)
        .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
        .join("&");

    const fetchChecklists = useCallback(async () => {
        if (!token || !query) return;
        try {
            setError("");
            const data = await apiFetch(`/checklist-instance?${query}`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            setChecklists(data.checklistInstances || []);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to load checklists");
        } finally {
            setIsLoading(false);
        }
    }, [token, query]);

    // Refresh whenever the page comes back into view (e.g. after ticking items)
    useFocusEffect(
        useCallback(() => {
            fetchChecklists();
        }, [fetchChecklists])
    );

    const open = checklists.filter((checklist) => checklist.status !== "completed");
    const done = checklists.filter((checklist) => checklist.status === "completed");
    const DONE_PREVIEW = 3;
    const visibleDone = showAllDone ? done : done.slice(0, DONE_PREVIEW);

    return (
        <Panel title="Checklists" icon="checkbox-outline">
            {isLoading ? (
                <LoadingState />
            ) : checklists.length === 0 ? (
                <EmptyState icon="checkbox-outline" text={emptyText} />
            ) : (
                <View>
                    {open.map((checklist, index) => (
                        <ChecklistRow
                            key={checklist._id}
                            checklist={checklist}
                            hideLinks={hideLinks}
                            last={index === open.length - 1 && done.length === 0}
                        />
                    ))}

                    {done.length ? (
                        <>
                            <Text style={[styles.groupLabel, open.length > 0 && styles.groupLabelSpaced]}>
                                COMPLETED ({done.length})
                            </Text>
                            {visibleDone.map((checklist, index) => (
                                <ChecklistRow
                                    key={checklist._id}
                                    checklist={checklist}
                                    hideLinks={hideLinks}
                                    last={index === visibleDone.length - 1}
                                />
                            ))}
                            {done.length > DONE_PREVIEW ? (
                                <Button
                                    label={showAllDone ? "Show fewer" : `Show all ${done.length}`}
                                    size="sm"
                                    variant="ghost"
                                    onPress={() => setShowAllDone((value) => !value)}
                                    style={styles.showAll}
                                />
                            ) : null}
                        </>
                    ) : null}
                </View>
            )}

            <ErrorBanner message={error} />

            {canStart ? (
                <View style={styles.footer}>
                    <Button label="Start checklist" icon="add" size="sm" variant="secondary" onPress={() => setShowStart(true)} />
                </View>
            ) : null}

            <StartChecklistModal
                visible={showStart}
                onClose={() => setShowStart(false)}
                token={token}
                preset={preset || filter}
            />
        </Panel>
    );
}

const styles = StyleSheet.create({
    row: {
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

    pressed: {
        opacity: 0.75,
    },

    statusIcon: {
        width: 34,
        height: 34,
        borderRadius: 17,
        backgroundColor: colors.primarySoft,
        alignItems: "center",
        justifyContent: "center",
    },

    statusIconDone: {
        backgroundColor: colors.liveSoft,
    },

    rowText: {
        flex: 1,
        gap: 4,
    },

    rowTitleLine: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
    },

    rowTitle: {
        color: colors.textPrimary,
        fontSize: 15,
        fontWeight: "700",
        flexShrink: 1,
    },

    rowLinks: {
        color: colors.textSecondary,
        fontSize: 13,
    },

    rowMeta: {
        color: colors.textMuted,
        fontSize: 12,
    },

    progressLine: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
    },

    // flexGrow, not flex: 1 - flex: 1 collapses the height to 0 in a column
    progressTrack: {
        flexGrow: 1,
        flexShrink: 1,
        alignSelf: "stretch",
        height: 6,
        borderRadius: 3,
        backgroundColor: colors.background,
        overflow: "hidden",
    },

    progressFill: {
        height: "100%",
        borderRadius: 3,
        backgroundColor: colors.primary,
    },

    progressComplete: {
        backgroundColor: colors.live,
    },

    progressText: {
        color: colors.textSecondary,
        fontSize: 12,
        fontWeight: "700",
        fontVariant: ["tabular-nums"],
        minWidth: 36,
        textAlign: "right",
    },

    groupLabel: {
        color: colors.textMuted,
        fontSize: 11,
        fontWeight: "800",
        letterSpacing: 1.1,
        marginBottom: 2,
    },

    groupLabelSpaced: {
        marginTop: 14,
    },

    showAll: {
        alignSelf: "flex-start",
        marginTop: 4,
    },

    footer: {
        marginTop: 12,
        alignItems: "flex-start",
    },
});
