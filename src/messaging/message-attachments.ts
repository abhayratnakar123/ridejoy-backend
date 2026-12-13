/**
 * Attachment contract for chat messages.
 *
 * Uploads never touch this API — the client pushes the file straight to
 * Cloudinary and sends us the resulting URL — so the whitelist below is our
 * only say over *what* can be attached. Keep it narrow: an executable or
 * archive URL rendered as a "document" bubble is a malware delivery path.
 */

/** Images the app renders inline. */
export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
] as const;

/** Documents the app renders as a download bubble. */
export const ALLOWED_FILE_MIME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/rtf',
  'text/plain',
  'text/csv',
] as const;

export const ALLOWED_ATTACHMENT_MIME_TYPES = [
  ...ALLOWED_IMAGE_MIME_TYPES,
  ...ALLOWED_FILE_MIME_TYPES,
] as const;

/**
 * Advisory cap (25 MB). The client declares the size, so this documents the
 * contract and catches honest mistakes; it is not a security control — the real
 * limit belongs on the Cloudinary upload preset.
 */
export const MAX_ATTACHMENT_SIZE_BYTES = 25 * 1024 * 1024;

/** Column width of `messages.file_name`. */
export const MAX_FILE_NAME_LENGTH = 255;

export function isImageMimeType(mimeType: string): boolean {
  return (ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(mimeType);
}

/**
 * Last-resort label for a document whose sender gave no `fileName`. A bubble
 * reading "abc123.pdf" is poor but navigable; one reading the full Cloudinary
 * URL is not.
 */
export function fileNameFromUrl(url: string): string | null {
  try {
    const last = new URL(url).pathname.split('/').filter(Boolean).pop();
    if (!last) return null;
    const decoded = decodeURIComponent(last).trim();
    return decoded ? decoded.slice(0, MAX_FILE_NAME_LENGTH) : null;
  } catch {
    return null;
  }
}

export function isAllowedAttachmentMimeType(mimeType: string): boolean {
  return (ALLOWED_ATTACHMENT_MIME_TYPES as readonly string[]).includes(
    mimeType,
  );
}
