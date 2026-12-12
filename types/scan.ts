export type ScanMatch = {
  subject_or_course: string;
  credit_unit: number | null;
  matched_reg_no: string;
  ca_score: number | null;
  exam_score: number | null;
  total_score: number | null;
  grade: string;
  image_clarity: "clear" | "slightly_blurry" | "unreadable_blurry";
  is_math_valid: boolean;
  audit_note: string;
  image_index: number;
};

export type EnhancedImage = {
  name: string;
  dataUrl: string;
  likelyBlurry: boolean;
  sharpness: number;
  width: number;
  height: number;
};
