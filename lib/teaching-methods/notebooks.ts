// 노트 엔진(구역 > 페이지 > 블록)을 쓰는 메뉴들. 같은 테이블에 notebook 값으로 나눠 저장한다.
//   methods    수업 방식  /teaching-methods  — 스크린샷이 많아 카드로 훑어보는 게 기본
//   philosophy 교육 철학  /pretty-words      — "흔들릴 때 다시 읽는" 페이지라 펼쳐 읽기가 기본
// (서버·클라이언트 양쪽에서 쓰므로 여기에는 설정값만 둔다)

export const notebookKeys = ["methods", "philosophy"] as const;
export type NotebookKey = (typeof notebookKeys)[number];

export const notebookViews = ["read", "cards"] as const;
export type NotebookView = (typeof notebookViews)[number];

export type NotebookConfig = {
  key: NotebookKey;
  label: string;
  basePath: string;
  defaultView: NotebookView;
  defaultSectionIcon: string;
  sectionPlaceholder: string;
};

export const notebooks: Record<NotebookKey, NotebookConfig> = {
  methods: {
    key: "methods",
    label: "수업 방식",
    basePath: "/teaching-methods",
    defaultView: "cards",
    defaultSectionIcon: "📘",
    sectionPlaceholder: "예: 내신 대비 수업",
  },
  philosophy: {
    key: "philosophy",
    label: "교육 철학",
    basePath: "/pretty-words",
    defaultView: "read",
    defaultSectionIcon: "🌱",
    sectionPlaceholder: "예: 상담할 때 지킬 것",
  },
};

export function resolveNotebookView(notebook: NotebookKey, value: string | undefined): NotebookView {
  return notebookViews.includes(value as NotebookView) ? (value as NotebookView) : notebooks[notebook].defaultView;
}
