const IMAGE_FIELD_NAMES = [
  "imageUrl",
  "image",
  "thumbnail",
  "thumbnailUrl",
  "thumb",
  "thumbUrl",
  "cover",
  "coverUrl",
  "photo",
  "photoUrl",
  "mediaUrl",
  "featuredImage",
  "imageId",
  "fileId",
  "driveFileId",
  "attachmentUrl",
  "hinhAnh",
  "anh",
  "urlAnh",
  "linkAnh",
  "image_url",
  "thumbnail_url"
] as const;

const RAW_DRIVE_ID = /^[a-zA-Z0-9_-]{20,}$/;
const EMPTY_IMAGE_VALUES = /^(?:-|n\/?a|null|undefined|none|no\s*image|kh[oô]ng\s*c[oó]\s*(?:ảnh|anh)|0)$/i;

/**
 * Ảnh dự phòng có sẵn trong ứng dụng: thẻ tin không bao giờ trống ảnh khi
 * nguồn tin thiếu ảnh. Ảnh này chỉ là ảnh minh họa chung của Trung tâm,
 * không khẳng định là ảnh của sự kiện trong bài.
 */
export const NEWS_IMAGE_FALLBACK_URL = "/images/political-education-digital-mobile.webp";

const driveThumbnail = (fileId: string): string =>
  `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w800`;

const extractDriveFileId = (value: string): string | undefined => {
  try {
    const url = new URL(value);
    if (!/(^|\.)drive\.google\.com$/i.test(url.hostname)) return undefined;

    const pathMatch = url.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/i);
    return pathMatch?.[1] || url.searchParams.get("id") || undefined;
  } catch {
    return undefined;
  }
};

const asCandidate = (value: unknown): string => {
  if (Array.isArray(value)) return asCandidate(value[0]);
  return typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
};

const resolveCandidate = (fieldName: string, value: unknown): string | undefined => {
  const candidate = asCandidate(value);
  if (!candidate || EMPTY_IMAGE_VALUES.test(candidate)) return undefined;

  const driveId = extractDriveFileId(candidate);
  if (driveId) return driveThumbnail(driveId);

  if (/^\/\//.test(candidate)) return `https:${candidate}`;
  if (/^https?:\/\//i.test(candidate) || /^data:image\//i.test(candidate) || candidate.startsWith("/")) {
    return candidate;
  }
  // Đường dẫn tương đối tới tệp ảnh trong ứng dụng, vd "images/tin.webp".
  if (/^[\w./-]+\.(?:webp|png|jpe?g|gif|avif|svg)(?:\?.*)?$/i.test(candidate)) {
    return candidate.startsWith("./") ? candidate.slice(1) : `/${candidate}`;
  }

  if (RAW_DRIVE_ID.test(candidate) && /(?:image|thumb|cover|photo|file|drive|media|hinh|anh)/i.test(fieldName)) {
    return driveThumbnail(candidate);
  }

  return undefined;
};

/**
 * Ảnh của một bản tin từ mọi trường ảnh nguồn dữ liệu có thể dùng
 * (imageUrl/thumbnail/cover/photo/Drive id…). Thiếu hoặc không hợp lệ thì
 * trả ảnh dự phòng của ứng dụng để thẻ tin không trống; truyền
 * `fallbackUrl = ""` khi nơi gọi thật sự cần phân biệt "không có ảnh".
 */
export function getNewsImageUrl(item: any, fallbackUrl: string = NEWS_IMAGE_FALLBACK_URL): string {
  if (item && typeof item === "object") {
    for (const fieldName of IMAGE_FIELD_NAMES) {
      const resolved = resolveCandidate(fieldName, item[fieldName]);
      if (resolved) return resolved;
    }
  }
  return fallbackUrl;
}

/** Bản tin có ảnh thật từ nguồn hay đang dùng ảnh dự phòng chung. */
export const hasOwnNewsImage = (item: any): boolean =>
  getNewsImageUrl(item, "") !== "";

export default getNewsImageUrl;
