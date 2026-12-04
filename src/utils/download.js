/**
 * download.js
 * Triggers a browser file download from a Blob and revokes the ObjectURL cleanly.
 */
export const downloadBlob = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;

    try {
        document.body?.appendChild(link);
        link.click();
    } finally {
        link.remove?.();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
};
