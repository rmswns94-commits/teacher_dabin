import type { ImageWidth, TeachingBlock } from "@/lib/validation/teaching-methods";

// 노션 "수업 방식" 기록 4개를 앱 블록으로 옮긴 것 (2026-12-15 노션 원본 기준).
// - 빨간 글씨는 ==강조==, 굵은 글씨는 **굵게**로 옮겼다.
// - 스크린샷 16장은 public/notion-import/teaching-methods/*.webp 로 넣어 두었다
//   (공개 저장소라 프로그램 계정 이름 배지는 가리고 브라우저 북마크 바는 잘라냈다).
//   [노션 기록 가져오기]를 누르면 브라우저가 이 파일들을 현재 학원의 Storage 폴더로 올리고,
//   서버는 올라간 경로로 아래 블록을 채워 구역·페이지를 만든다.
// - 노션의 빈 줄(간격용 빈 블록)은 옮기지 않았다.

export const NOTION_IMPORT_ASSET_DIR = "/notion-import/teaching-methods";

export const notionImportAssetKeys = [
  "install-01",
  "install-02",
  "install-03",
  "install-04",
  "progress-01",
  "progress-02",
  "progress-03",
  "progress-04",
  "progress-05",
  "progress-06",
  "progress-07",
  "progress-08",
  "progress-09",
  "progress-10",
  "progress-11",
  "progress-12",
] as const;

export type NotionImportAssetKey = (typeof notionImportAssetKeys)[number];

type ImportBlock =
  | Exclude<TeachingBlock, { type: "image" }>
  | { type: "image"; asset: NotionImportAssetKey; caption?: string; width?: ImageWidth };

type ImportPage = { title: string; icon: string; blocks: ImportBlock[] };
type ImportSection = { title: string; icon: string; pages: ImportPage[] };

let seq = 0;
const id = () => `n${(seq += 1)}`;

const h = (level: 1 | 2 | 3, text: string): ImportBlock => ({ id: id(), type: "heading", level, text });
const p = (text: string): ImportBlock => ({ id: id(), type: "text", text });
const ol = (text: string): ImportBlock => ({ id: id(), type: "numbered", text });
const ul = (text: string): ImportBlock => ({ id: id(), type: "bulleted", text });
const quote = (text: string): ImportBlock => ({ id: id(), type: "quote", text });
const divider = (): ImportBlock => ({ id: id(), type: "divider" });
const callout = (icon: string, tone: "gray" | "yellow" | "blue" | "green", text: string): ImportBlock => ({
  id: id(),
  type: "callout",
  icon,
  tone,
  text,
});
const img = (asset: NotionImportAssetKey, width: ImageWidth = "full", caption = ""): ImportBlock => ({
  type: "image",
  asset,
  width,
  caption,
});
const link = (label: string, url: string): ImportBlock => ({ id: id(), type: "link", label, url });

const ENGLISH_SOFTWARE_RULE =
  "==당일에 배운 Chapter을 선택==하여 Thought Unit과 Role Play의 정해진 횟수를 채우면 ==당근 10p==를 얻게 됩니다.\n\n(당일에 배운 Chapter을 학습하여도 할당량이 채워지지 않으면 그 전 시간에 배운 Chapter을 복습하거나 다음 시간에 배울 Chapter을 예습하여 채웁니다.)";
const VOCA_RACE_RULE = "==당일에 배운 Chapter을 선택==하여 학습하면 ==당근 10p==를 얻게 됩니다.";

const sections: ImportSection[] = [
  {
    title: "교재 수업 방식",
    icon: "📘",
    pages: [
      {
        title: "GnB 교재 수업 방식",
        icon: "🎓",
        blocks: [
          callout("💡", "gray", "**[생각 단위] + [연결 질문] + [GnB Online Program] + [학습 관리 시스템]**"),
          callout("🗣️", "gray", "**GnB 영어교육의 핵심은 “영어 말하기”**"),
          h(1, "[생각 단위]"),
          p("ex) I went / to Incheon Airport / to see / my American friend. //  → 4개의 생각 단위"),
          p(
            "⇒ 생각 단위 누적확장을 통한 말하기 연습으로 우리말과 다른 영어식 어순을 터득하게 되고, (단어를 다양하게 활용하며) 문장을 생각단위에 걸쳐 확장할 수 있다.",
          ),
          h(1, "[연결 질문]"),
          p("ex) 생각 단위 사이에서 생겨나는 질문"),
          {
            id: id(),
            type: "table",
            hasHeader: true,
            rows: [
              ["I went", "to Incheon Airport", "to see", "my American friend. //"],
              ["", "[어디에?]", "[무엇 하러?]", "[누구를?]"],
            ],
          },
          p("⇒ 생각 단위 사이에서 생겨나는 질문을 통해 영어의 어순과 언어예측능력을 기를 수 있다."),
          callout(
            "✨",
            "yellow",
            "**[생각 단위] + [연결 질문] = 영어식 어순 터득 → 영어문장생성능력 강화 → 영어의사소통능력 완성**",
          ),
          h(1, "교육 순서"),
          h(2, "1. [생각 단위]의 누적확장에 의한 Speaking 연습"),
          h(3, "<우리말 불러주기>"),
          ol("나는 갔다"),
          ol("나는 갔다 - 인천공항에"),
          ol("나는 갔다 인천공항에 - 마중하러"),
          ol("나는 갔다 인천공항에 마중하러 - 나의 미국인 친구를"),
          ol("나는 갔다 인천공항에 마중하러 나의 미국인 친구를"),
          h(2, "2. [연결 질문]을 사용한 Speaking 연습"),
          h(3, "<연결질문을 사용한 우리말 불러주기>"),
          ol("나는 갔다"),
          ol("[어디에?]"),
          ol("[무엇 하러?]"),
          ol("[누구를?]"),
          h(2, "3. 눈을 감고 머릿속으로 상황을 그리며 Speaking 연습"),
          h(3, "<우리말 불러주기>"),
          quote("“상황을 머릿속에 그림으로 생생하게 그리며 큰소리로 말해 보세요!”"),
          h(1, "수업 진행 순서"),
          ol("단어 시험"),
          ol("Let’s Review"),
          ol("저번 과 Dictation"),
          callout("📋", "blue", "이 때 결석자 체크 + 결석자 보충, 교차수업 친구들 관리"),
          link("노션 원본 보기", "https://app.notion.com/p/diveintodavin/GnB-affdcc06df02439ea3f66c267230cb52"),
        ],
      },
    ],
  },
  {
    title: "온라인 프로그램",
    icon: "💻",
    pages: [
      {
        title: "온라인 프로그램 설치법",
        icon: "💿",
        blocks: [
          h(1, "PC용"),
          ol("https://gnbenglish.com/ ==접속=="),
          img("install-01"),
          ol("아래로 내려가서 “지앤비 스마트러닝”의 ==“지앤비 온라인 프로그램&앱 다운로드”== 클릭"),
          img("install-02"),
          ol("==“GnB 온라인 프로그램”==의 “Download” 버튼 클릭 후 ==설치==하기"),
          img("install-03"),
          divider(),
          h(1, "App용"),
          ol("==구글 플레이 스토어/앱스토어== 들어가기"),
          ol("“GnB English-GnB영어학원생용”, “GnB Voca Race” 2개 ==다운로드== 받기"),
          img("install-04"),
          link("노션 원본 보기", "https://diveintodavin.notion.site/0721d3206308451197191c86687ccfc8"),
        ],
      },
      {
        title: "온라인 프로그램 진행법",
        icon: "📱",
        blocks: [
          callout(
            "🥕",
            "yellow",
            "==2개의 온라인 학습 어플==로 복습하여 총 20p의 ==당근을 획득==하는 것이 하루의 ==목표치==입니다.",
          ),
          h(1, "Phonics Buddy 교재"),
          img("progress-01", "full", "Teacher’s Board → English Software"),
          img("progress-02", "full", "Phonics Buddy Book 선택"),
          img("progress-03", "full", "Chant → Practice → Story → Game"),
          p("==Chant→Practice→Story→Game순==으로 모두 복습을 하면 됩니다."),
          p("(Chant와 Story는 재생 버튼을 누르고 건너뛰기 없이 처음부터 끝까지 재생해야 합니다.)"),
          img("progress-04", "full", "Game: Listening · Reading · Words"),
          p("Game은 ==3개의 파트==가 있습니다. 모두 학습해야 합니다."),
          divider(),
          h(1, "GnB Line 교재"),
          h(2, "PC용"),
          h(3, "1. Voca-Race"),
          img("progress-05"),
          img("progress-06"),
          p(VOCA_RACE_RULE),
          h(3, "2. English Software"),
          img("progress-07"),
          img("progress-08"),
          p(ENGLISH_SOFTWARE_RULE),
          h(2, "App용"),
          h(3, "<GnB English-GnB영어학원생용 어플>"),
          img("progress-09", "half"),
          img("progress-10", "half"),
          p(ENGLISH_SOFTWARE_RULE),
          h(3, "<GnB Voca Race 어플>"),
          img("progress-11", "half"),
          img("progress-12", "half"),
          p(VOCA_RACE_RULE),
          link("노션 원본 보기", "https://diveintodavin.notion.site/ff64d6face1548d6a7c0fca5792033a4"),
        ],
      },
    ],
  },
  {
    title: "성적 · 평가",
    icon: "📝",
    pages: [
      {
        title: "성적표 작성 방법",
        icon: "🧾",
        blocks: [
          h(2, "보낼 서류 4장"),
          ol("성적표"),
          ol("당근"),
          ol("다음달 계획표"),
          ol("Final Test 시험지"),
          callout("✍️", "blue", "4장 부모님께 보낸 후 ==사인 받아오기=="),
          h(2, "성적 우수자"),
          ul("Final Test 100점 + 당근 B등급 이상"),
          ul("Final Test 90점 + 당근 B등급 이상"),
          link("노션 원본 보기", "https://app.notion.com/p/diveintodavin/35e4ae827e6b46d196bb2cd009ca0452"),
        ],
      },
    ],
  },
];

// 올라간 이미지 경로(asset → Storage 경로)로 블록을 채운 구역·페이지 목록
export function buildNotionImport(assetPaths: Record<NotionImportAssetKey, string>) {
  return sections.map((section) => ({
    title: section.title,
    icon: section.icon,
    pages: section.pages.map((page) => ({
      title: page.title,
      icon: page.icon,
      blocks: page.blocks.map((block, index): TeachingBlock => {
        if (block.type !== "image") {
          return block;
        }
        return {
          id: `img${index}`,
          type: "image",
          path: assetPaths[block.asset],
          caption: block.caption ?? "",
          width: block.width ?? "full",
        };
      }),
    })),
  }));
}
