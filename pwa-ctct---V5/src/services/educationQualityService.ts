import type { EducationQualityRecords } from "../types";

const STORAGE_KEY = "cdspct_education_quality_v1";
const DEMO_STORAGE_KEY = "cdspct_demo_education_quality_v1";

const storageKey = (namespace?: "demo") => namespace === "demo" ? DEMO_STORAGE_KEY : STORAGE_KEY;

const emptyRecords = (): EducationQualityRecords => ({
  reflections: [],
  remediationPlans: [],
  assessments: [],
  effectiveness: [],
  recognitions: []
});

const asArray = <T,>(value: unknown): T[] => Array.isArray(value) ? value as T[] : [];

export const educationQualityService = {
  load(namespace?: "demo"): EducationQualityRecords {
    try {
      const raw = localStorage.getItem(storageKey(namespace));
      if (!raw) return emptyRecords();
      const parsed = JSON.parse(raw) as Partial<EducationQualityRecords>;
      return {
        reflections: asArray(parsed.reflections),
        remediationPlans: asArray(parsed.remediationPlans),
        assessments: asArray(parsed.assessments),
        effectiveness: asArray(parsed.effectiveness),
        recognitions: asArray(parsed.recognitions)
      };
    } catch {
      return emptyRecords();
    }
  },

  save(records: EducationQualityRecords, namespace?: "demo"): void {
    try {
      localStorage.setItem(storageKey(namespace), JSON.stringify(records));
    } catch {
      // Thiết bị chặn lưu trữ: giao diện vẫn giữ dữ liệu trong phiên hiện tại.
    }
  },

  createId(prefix: string): string {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }
};

export const editorialStatusLabel = (status?: string): string => {
  switch (status) {
    case "draft": return "Đang biên soạn";
    case "reviewing": return "Đang thẩm định";
    case "approved": return "Đã phê duyệt";
    case "published": return "Đã phát hành";
    case "needs_update": return "Cần cập nhật";
    default: return "Chưa ghi trạng thái thẩm định";
  }
};
