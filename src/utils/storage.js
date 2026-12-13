import { storage } from '../firebase';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';

const compressImageToWebp = async (file, maxDim = 1600, quality = 0.82) => {
    if (typeof document === 'undefined' || !(file instanceof Blob)) return file;
    const type = (file.type || '').toLowerCase();
    if (!type.startsWith('image/') || type === 'image/svg+xml' || type === 'image/gif') return file;
    if (type === 'image/webp' && file.size <= 300 * 1024) return file;

    let objectUrl = null;
    try {
        objectUrl = URL.createObjectURL(file);
        const img = await new Promise((resolve, reject) => {
            const el = new Image();
            el.onload = () => resolve(el);
            el.onerror = reject;
            el.src = objectUrl;
        });
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) return file;

        const scale = Math.min(1, maxDim / Math.max(w, h));
        const targetW = Math.max(1, Math.round(w * scale));
        const targetH = Math.max(1, Math.round(h * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return file;
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const webpBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
        if (webpBlob && webpBlob.size > 0 && (webpBlob.size < file.size || type !== 'image/webp')) {
            return webpBlob;
        }
        return file;
    } catch {
        return file;
    } finally {
        if (objectUrl) {
            try { URL.revokeObjectURL(objectUrl); } catch { /* ignore */ }
        }
    }
};

/**
 * Uploads a file to Firebase Storage (with automatic client WebP compression).
 * 
 * @param {File|Blob} file - The file to upload.
 * @param {string} path - The exact path in Firebase Storage (e.g. 'lyfit_users/123/profile/pic_456')
 * @returns {Promise<string>} The download URL of the uploaded file.
 */
export const uploadImageToFirebase = async (file, path) => {
    try {
        const preparedFile = await compressImageToWebp(file);
        const storageRef = ref(storage, path);
        await uploadBytes(storageRef, preparedFile);
        const downloadUrl = await getDownloadURL(storageRef);
        return downloadUrl;
    } catch (error) {
        console.error("Firebase Storage upload error:", error);
        throw new Error(error.message || "Gagal mengunggah gambar ke Firebase Storage");
    }
};
