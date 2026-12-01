// Picking, shrinking and uploading attachments (photos and PDFs).

import { Platform } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";

import { apiFetch } from "../assets/api";

export const MAX_FILE_MB = 10;
const MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024;
// Photos are shrunk to this size before upload - plenty to read a setup
// sheet or see the car, and keeps storage use down
const MAX_PHOTO_SIDE = 2000;

export type Attachment = {
    _id: string;
    fileName: string;
    contentType: string;
    size: number;
    createdAt: string;
    uploadedBy?: { name?: string; email?: string };
    url: string; // signed link, relative to the API
};

// A file chosen on this device but not uploaded yet
export type PickedFile = {
    key: string;
    uri: string;
    name: string;
    mimeType: string;
    size?: number;
    file?: Blob; // web only
};

export type PickSource = "library" | "camera" | "files";

export function isImage(contentType: string) {
    return contentType.startsWith("image/");
}

export function formatFileSize(bytes?: number) {
    if (!bytes) return "";
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

let keyCounter = 0;
const newKey = () => `picked-${Date.now()}-${keyCounter++}`;

// Open the photo library, camera or file browser. Returns [] if cancelled.
export async function pickFiles(source: PickSource): Promise<PickedFile[]> {
    if (source === "files") {
        const result = await DocumentPicker.getDocumentAsync({
            type: ["application/pdf", "image/*"],
            multiple: true,
            copyToCacheDirectory: true,
        });
        if (result.canceled) return [];
        return result.assets.map((asset) => ({
            key: newKey(),
            uri: asset.uri,
            name: asset.name,
            mimeType: asset.mimeType || "application/octet-stream",
            size: asset.size,
            file: asset.file,
        }));
    }

    if (source === "camera") {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) throw new Error("Camera permission is needed to take a photo");
    }

    const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ["images"],
        allowsMultipleSelection: source === "library",
        quality: 1,
    };
    const result =
        source === "camera"
            ? await ImagePicker.launchCameraAsync(options)
            : await ImagePicker.launchImageLibraryAsync(options);

    if (result.canceled) return [];
    return result.assets.map((asset, index) => ({
        key: newKey(),
        uri: asset.uri,
        name: asset.fileName || `photo-${Date.now()}-${index + 1}.jpg`,
        mimeType: asset.mimeType || "image/jpeg",
        size: asset.fileSize,
        file: asset.file,
    }));
}

// Shrink big photos to a sensible size (as JPEG). PDFs, and anything that
// can't be processed (e.g. HEIC in a desktop browser), are sent unchanged.
async function shrinkPhoto(file: PickedFile): Promise<PickedFile> {
    if (!isImage(file.mimeType)) return file;

    try {
        const original = await manipulateAsync(file.uri, []);
        const longest = Math.max(original.width, original.height);
        const resize =
            longest > MAX_PHOTO_SIDE
                ? [{ resize: original.width >= original.height ? { width: MAX_PHOTO_SIDE } : { height: MAX_PHOTO_SIDE } }]
                : [];

        const result = await manipulateAsync(file.uri, resize, { compress: 0.8, format: SaveFormat.JPEG });
        const name = file.name.replace(/\.[a-z0-9]+$/i, "") + ".jpg";
        return { ...file, uri: result.uri, name, mimeType: "image/jpeg", file: undefined, size: undefined };
    } catch {
        return file;
    }
}

async function appendFile(form: FormData, file: PickedFile) {
    if (Platform.OS === "web") {
        const blob = file.file ?? (await (await fetch(file.uri)).blob());
        if (blob.size > MAX_FILE_BYTES) throw new Error(`"${file.name}" is bigger than ${MAX_FILE_MB} MB`);
        form.append("files", blob, file.name);
    } else {
        // React Native's FormData takes { uri, name, type }
        form.append("files", { uri: file.uri, name: file.name, type: file.mimeType } as any);
    }
}

// Upload files to a setup. Photos are shrunk first.
export async function uploadSetupAttachments(setupId: string, files: PickedFile[], token: string | null) {
    if (files.length === 0) return [];

    const form = new FormData();
    for (const file of files) {
        await appendFile(form, await shrinkPhoto(file));
    }

    const data = await apiFetch(`/attachments/setup/${setupId}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
    });

    return (data.attachments || []) as Attachment[];
}
