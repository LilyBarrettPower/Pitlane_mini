// Attachments (photos, PDFs): the "Add files" control, the list of files
// waiting to upload (used in the setup form), and the Attachments card shown
// on the setup page.

import { useEffect, useState } from "react";
import { Image, Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as WebBrowser from "expo-web-browser";

import { apiFetch, apiUrl } from "../assets/api";
import { colors } from "../constants/theme";
import {
    Attachment,
    MAX_FILE_MB,
    PickSource,
    PickedFile,
    formatFileSize,
    isImage,
    pickFiles,
    uploadSetupAttachments,
} from "../constants/attachments";
import { Button, EmptyState, ErrorBanner, LoadingState, Panel } from "./ui/kit";

const SOURCES: { source: PickSource; label: string; icon: React.ComponentProps<typeof Ionicons>["name"] }[] = [
    { source: "library", label: "Photo library", icon: "images-outline" },
    { source: "camera", label: "Take photo", icon: "camera-outline" },
    { source: "files", label: "Files", icon: "document-outline" },
];

// ---------- Add files ----------

// On a computer this opens the file picker straight away. On a phone it
// offers the photo library, the camera or files.
export function AddFilesButton({
    onPicked,
    onError,
    loading,
    size = "sm",
}: {
    onPicked: (files: PickedFile[]) => void;
    onError: (message: string) => void;
    loading?: boolean;
    size?: "sm" | "md";
}) {
    const [showSources, setShowSources] = useState(false);

    async function pick(source: PickSource) {
        setShowSources(false);
        try {
            onError("");
            const files = await pickFiles(source);
            const tooBig = files.find((file) => file.size && file.size > MAX_FILE_MB * 1024 * 1024 && !isImage(file.mimeType));
            if (tooBig) {
                onError(`"${tooBig.name}" is bigger than ${MAX_FILE_MB} MB`);
                return;
            }
            if (files.length) onPicked(files);
        } catch (error) {
            onError(error instanceof Error ? error.message : "Couldn't open the picker");
        }
    }

    return (
        <View style={styles.addWrap}>
            <Button
                label="Add files"
                icon="attach-outline"
                size={size}
                variant="secondary"
                loading={loading}
                onPress={() => (Platform.OS === "web" ? pick("files") : setShowSources((open) => !open))}
            />

            {showSources ? (
                <View style={styles.sourceRow}>
                    {SOURCES.map((item) => (
                        <Pressable
                            key={item.source}
                            style={({ pressed }) => [styles.sourceButton, pressed && styles.pressed]}
                            onPress={() => pick(item.source)}
                        >
                            <Ionicons name={item.icon} size={16} color={colors.primaryLight} />
                            <Text style={styles.sourceText}>{item.label}</Text>
                        </Pressable>
                    ))}
                </View>
            ) : null}
        </View>
    );
}

function FileIcon({ contentType }: { contentType: string }) {
    return (
        <View style={styles.fileIcon}>
            <Ionicons
                name={contentType === "application/pdf" ? "document-text-outline" : "image-outline"}
                size={22}
                color={colors.textMuted}
            />
        </View>
    );
}

// ---------- Files chosen in the setup form, uploaded when it's saved ----------

export function PendingFiles({
    files,
    onChange,
    disabled,
}: {
    files: PickedFile[];
    onChange: (files: PickedFile[]) => void;
    disabled?: boolean;
}) {
    const [error, setError] = useState("");

    return (
        <View style={styles.pendingWrap}>
            {files.map((file) => (
                <View key={file.key} style={styles.fileRow}>
                    {isImage(file.mimeType) ? (
                        <Image source={{ uri: file.uri }} style={styles.thumb} />
                    ) : (
                        <FileIcon contentType={file.mimeType} />
                    )}
                    <View style={styles.fileText}>
                        <Text style={styles.fileName} numberOfLines={1}>{file.name}</Text>
                        <Text style={styles.fileMeta}>{formatFileSize(file.size) || "Ready to upload"}</Text>
                    </View>
                    <Pressable
                        hitSlop={8}
                        disabled={disabled}
                        accessibilityLabel={`Remove ${file.name}`}
                        style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
                        onPress={() => onChange(files.filter((item) => item.key !== file.key))}
                    >
                        <Ionicons name="close" size={18} color={colors.textMuted} />
                    </Pressable>
                </View>
            ))}

            <ErrorBanner message={error} />

            <AddFilesButton onPicked={(picked) => onChange([...files, ...picked])} onError={setError} />
            <Text style={styles.hint}>Photos and PDFs, up to {MAX_FILE_MB} MB each. Uploaded when you save.</Text>
        </View>
    );
}

// ---------- Attachments card on the setup page ----------

async function openAttachment(attachment: Attachment) {
    const url = apiUrl(attachment.url);
    if (Platform.OS === "web") {
        window.open(url, "_blank", "noopener");
    } else {
        await WebBrowser.openBrowserAsync(url);
    }
}

function AttachmentThumb({ attachment }: { attachment: Attachment }) {
    const [failed, setFailed] = useState(false);

    // HEIC photos can't be previewed everywhere - show an icon instead
    if (!isImage(attachment.contentType) || failed) return <FileIcon contentType={attachment.contentType} />;

    return <Image source={{ uri: apiUrl(attachment.url) }} style={styles.thumb} onError={() => setFailed(true)} />;
}

export function SetupAttachmentsPanel({
    setupId,
    token,
    canAdd,
    canDelete,
}: {
    setupId: string;
    token: string | null;
    canAdd: boolean;
    canDelete: boolean;
}) {
    const [attachments, setAttachments] = useState<Attachment[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isUploading, setIsUploading] = useState(false);
    const [error, setError] = useState("");
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
    const [deletingId, setDeletingId] = useState<string | null>(null);

    async function fetchAttachments() {
        try {
            const data = await apiFetch(`/attachments/setup/${setupId}`, {
                headers: { Authorization: `Bearer ${token}` },
            });
            setAttachments(data.attachments || []);
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to load files");
        } finally {
            setIsLoading(false);
        }
    }

    useEffect(() => {
        if (token && setupId) {
            setIsLoading(true);
            fetchAttachments();
        }
    }, [token, setupId]);

    async function handlePicked(files: PickedFile[]) {
        try {
            setIsUploading(true);
            setError("");
            await uploadSetupAttachments(setupId, files, token);
            await fetchAttachments();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Upload failed");
        } finally {
            setIsUploading(false);
        }
    }

    async function handleDelete(attachment: Attachment) {
        try {
            setDeletingId(attachment._id);
            setError("");
            await apiFetch(`/attachments/${attachment._id}`, {
                method: "DELETE",
                headers: { Authorization: `Bearer ${token}` },
            });
            setConfirmDeleteId(null);
            await fetchAttachments();
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to remove file");
        } finally {
            setDeletingId(null);
        }
    }

    async function handleOpen(attachment: Attachment) {
        try {
            await openAttachment(attachment);
        } catch {
            setError("Couldn't open the file");
        }
    }

    return (
        <Panel title="Attachments" icon="attach-outline">
            {isLoading ? (
                <LoadingState />
            ) : attachments.length === 0 ? (
                <EmptyState icon="attach-outline" text="No photos or documents attached." />
            ) : (
                attachments.map((attachment, index) => (
                    <View
                        key={attachment._id}
                        style={[styles.fileRow, styles.listRow, index === attachments.length - 1 && styles.listRowLast]}
                    >
                        <Pressable
                            style={({ pressed }) => [styles.fileOpen, pressed && styles.pressed]}
                            onPress={() => handleOpen(attachment)}
                            accessibilityLabel={`Open ${attachment.fileName}`}
                        >
                            <AttachmentThumb attachment={attachment} />
                            <View style={styles.fileText}>
                                <Text style={styles.fileName} numberOfLines={1}>{attachment.fileName}</Text>
                                <Text style={styles.fileMeta} numberOfLines={1}>
                                    {[
                                        formatFileSize(attachment.size),
                                        attachment.uploadedBy?.name || attachment.uploadedBy?.email,
                                        new Date(attachment.createdAt).toLocaleDateString("en-NZ"),
                                    ]
                                        .filter(Boolean)
                                        .join(" · ")}
                                </Text>
                            </View>
                        </Pressable>

                        {canDelete ? (
                            confirmDeleteId === attachment._id ? (
                                <View style={styles.confirmRow}>
                                    <Button label="Cancel" size="sm" variant="secondary" onPress={() => setConfirmDeleteId(null)} />
                                    <Button
                                        label="Remove"
                                        size="sm"
                                        variant="danger"
                                        loading={deletingId === attachment._id}
                                        onPress={() => handleDelete(attachment)}
                                    />
                                </View>
                            ) : (
                                <Pressable
                                    hitSlop={8}
                                    accessibilityLabel={`Remove ${attachment.fileName}`}
                                    style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
                                    onPress={() => setConfirmDeleteId(attachment._id)}
                                >
                                    <Ionicons name="trash-outline" size={17} color={colors.textMuted} />
                                </Pressable>
                            )
                        ) : null}
                    </View>
                ))
            )}

            <ErrorBanner message={error} />

            {canAdd ? (
                <View style={styles.panelFooter}>
                    <AddFilesButton onPicked={handlePicked} onError={setError} loading={isUploading} />
                    <Text style={styles.hint}>Photos and PDFs, up to {MAX_FILE_MB} MB each.</Text>
                </View>
            ) : null}
        </Panel>
    );
}

const styles = StyleSheet.create({
    pressed: {
        opacity: 0.75,
    },

    addWrap: {
        gap: 8,
        alignItems: "flex-start",
    },

    sourceRow: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 8,
    },

    sourceButton: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderRadius: 999,
        backgroundColor: colors.background,
        borderWidth: 1,
        borderColor: colors.borderDark,
    },

    sourceText: {
        color: colors.textPrimary,
        fontSize: 13,
        fontWeight: "600",
    },

    pendingWrap: {
        gap: 10,
    },

    fileRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
    },

    listRow: {
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderBottomColor: colors.borderDark,
    },

    listRowLast: {
        borderBottomWidth: 0,
    },

    fileOpen: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
    },

    thumb: {
        width: 48,
        height: 48,
        borderRadius: 10,
        backgroundColor: colors.background,
    },

    fileIcon: {
        width: 48,
        height: 48,
        borderRadius: 10,
        backgroundColor: colors.background,
        borderWidth: 1,
        borderColor: colors.borderDark,
        alignItems: "center",
        justifyContent: "center",
    },

    fileText: {
        flex: 1,
        gap: 2,
    },

    fileName: {
        color: colors.textPrimary,
        fontSize: 14,
        fontWeight: "700",
    },

    fileMeta: {
        color: colors.textMuted,
        fontSize: 12,
    },

    iconButton: {
        width: 34,
        height: 34,
        borderRadius: 17,
        alignItems: "center",
        justifyContent: "center",
    },

    confirmRow: {
        flexDirection: "row",
        gap: 6,
    },

    panelFooter: {
        gap: 6,
        marginTop: 12,
    },

    hint: {
        color: colors.textMuted,
        fontSize: 12,
    },
});
