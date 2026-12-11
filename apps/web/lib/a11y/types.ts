export type AccessibilityAuditSummary = {
  totalImages: number;
  missingAlt: number;
  emptyAlt: number;
  samples: Array<{
    id: string;
    title: string | null;
    folder: string | null;
    url: string | null;
  }>;
};
