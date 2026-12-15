// 노트 첨부 파일("파일" 블록)이 받는 형식 — 확장자 → 저장할 MIME · 종류.
// Storage bucket의 allowed_mime_types(supabase/migrations/20261220000001_create_teaching_method_files.sql)와
// 같은 목록이어야 한다. 서버·브라우저 양쪽에서 쓰므로 설정값만 둔다.
//
// 여는 방식(open)
//   inline  앱 안 미리보기 창 (사진·영상·소리)
//   tab     새 창에서 브라우저가 바로 보여 준다 (PDF·텍스트)
//   office  iPhone/iPad Safari는 새 창에서 바로 보여 준다(그 화면에서 Word·Excel 앱으로 넘기기).
//           다른 기기는 브라우저가 보여 주지 못하므로 [다운로드]만 (설치된 프로그램으로 열기)
//   none    브라우저가 보여 줄 수 없다 — [다운로드] (한글은 한컴오피스 앱으로 열기)

export const fileKinds = ["hwp", "word", "excel", "powerpoint", "pdf", "text", "zip", "audio", "video", "image"] as const;
export type FileKind = (typeof fileKinds)[number];

export type FileOpenMode = "inline" | "tab" | "office" | "none";

export const TM_FILE_TYPES = {
  hwp: { mime: "application/x-hwp", kind: "hwp" },
  hwpx: { mime: "application/vnd.hancom.hwpx", kind: "hwp" },
  doc: { mime: "application/msword", kind: "word" },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", kind: "word" },
  xls: { mime: "application/vnd.ms-excel", kind: "excel" },
  xlsx: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", kind: "excel" },
  csv: { mime: "text/csv", kind: "excel" },
  ppt: { mime: "application/vnd.ms-powerpoint", kind: "powerpoint" },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", kind: "powerpoint" },
  pdf: { mime: "application/pdf", kind: "pdf" },
  txt: { mime: "text/plain", kind: "text" },
  zip: { mime: "application/zip", kind: "zip" },
  mp3: { mime: "audio/mpeg", kind: "audio" },
  m4a: { mime: "audio/mp4", kind: "audio" },
  wav: { mime: "audio/wav", kind: "audio" },
  mp4: { mime: "video/mp4", kind: "video" },
  mov: { mime: "video/quicktime", kind: "video" },
  jpg: { mime: "image/jpeg", kind: "image" },
  jpeg: { mime: "image/jpeg", kind: "image" },
  png: { mime: "image/png", kind: "image" },
  gif: { mime: "image/gif", kind: "image" },
  webp: { mime: "image/webp", kind: "image" },
  heic: { mime: "image/heic", kind: "image" },
} as const satisfies Record<string, { mime: string; kind: FileKind }>;

export type FileExtension = keyof typeof TM_FILE_TYPES;

export const TM_FILE_EXTENSIONS = Object.keys(TM_FILE_TYPES) as FileExtension[];

// 한 파일 최대 크기 — Supabase Free 플랜의 파일당 한도 (bucket file_size_limit과 같다)
export const TM_FILE_MAX_BYTES = 50 * 1024 * 1024;

export const fileKindMeta: Record<
  FileKind,
  { label: string; open: FileOpenMode; badgeClass: string }
> = {
  hwp: { label: "한글", open: "none", badgeClass: "bg-[#e7f0fb] text-[#1f5fae]" },
  word: { label: "워드", open: "office", badgeClass: "bg-[#e6edf8] text-[#2b579a]" },
  excel: { label: "엑셀", open: "office", badgeClass: "bg-[#e5f3eb] text-[#1d6b40]" },
  powerpoint: { label: "파워포인트", open: "office", badgeClass: "bg-[#fbebe4] text-[#b7472a]" },
  pdf: { label: "PDF", open: "tab", badgeClass: "bg-[#fbe7e6] text-[#c0392b]" },
  text: { label: "텍스트", open: "tab", badgeClass: "bg-[#f0f0f3] text-[#4c4c55]" },
  zip: { label: "압축 파일", open: "none", badgeClass: "bg-[#f4efe2] text-[#7a6224]" },
  audio: { label: "소리", open: "inline", badgeClass: "bg-[#f1eafb] text-[#6b3fa0]" },
  video: { label: "영상", open: "inline", badgeClass: "bg-[#fdeaf2] text-[#a8336b]" },
  image: { label: "사진", open: "inline", badgeClass: "bg-[#e8f5f6] text-[#1f7480]" },
};

// 파일 선택 창에 줄 accept (iPad 파일 앱에서도 이 형식들만 고를 수 있게 확장자 + MIME)
export const TM_FILE_ACCEPT = [
  ...TM_FILE_EXTENSIONS.map((ext) => `.${ext}`),
  ...new Set(Object.values(TM_FILE_TYPES).map((type) => type.mime)),
].join(",");

export function isFileExtension(value: string): value is FileExtension {
  return Object.prototype.hasOwnProperty.call(TM_FILE_TYPES, value);
}

// "3월 단어시험.HWP" → "hwp" (받지 않는 형식이면 null)
export function fileExtensionOf(name: string): FileExtension | null {
  const match = name.trim().toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = match?.[1] ?? "";
  return isFileExtension(ext) ? ext : null;
}

// 저장 경로({학원 id}/{uuid}.{확장자})의 확장자
export function storedFileExtension(path: string): FileExtension | null {
  const ext = path.slice(path.lastIndexOf(".") + 1);
  return isFileExtension(ext) ? ext : null;
}

export function fileKindOfPath(path: string): FileKind {
  const ext = storedFileExtension(path);
  return ext ? TM_FILE_TYPES[ext].kind : "zip";
}

// 저장 경로의 파일 id (앱 주소 /…/files/{id}에 쓴다)
export function storedFileId(path: string) {
  const name = path.slice(path.indexOf("/") + 1);
  return name.slice(0, name.lastIndexOf("."));
}

export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`;
  const mb = bytes / (1024 * 1024);
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)}MB`;
}

// 다운로드할 때 쓸 이름 — 화면에 보이는 이름에 원래 확장자를 붙인다 (이름을 고치다 확장자를 지워도 열리게).
// 파일 이름에 쓸 수 없는 글자(/ \ : * ? " < > | 제어 문자)는 바꾼다.
export function fileDownloadName(name: string, path: string) {
  const ext = storedFileExtension(path) ?? "";
  const cleaned = name.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, "_").replace(/\s+/g, " ").trim() || "첨부 파일";
  if (!ext || cleaned.toLowerCase().endsWith(`.${ext}`)) {
    return cleaned;
  }
  return `${cleaned}.${ext}`;
}
