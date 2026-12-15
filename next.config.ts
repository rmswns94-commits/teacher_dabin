import type { NextConfig } from "next";

// PDF를 만드는 라우트(헤드리스 Chrome)는 런타임에 파일을 읽는다 — 정적 추적이 놓치지 않게 함수 번들에 포함한다.
//   · @sparticuz/chromium/bin: 서버리스용 Chromium(brotli 압축) — Vercel에서 실행 파일로 풀어 쓴다
//   · assets/pdf-fonts: 서버에 없는 한글(Pretendard)·컬러 이모지(Noto Color Emoji) 웹폰트
const pdfRuntimeFiles = ["./node_modules/@sparticuz/chromium/bin/**", "./assets/pdf-fonts/**"];

// 키는 picomatch glob이라 동적 경로를 추가할 때는 대괄호를 이스케이프해야 한다 ("/x/[token]"은 문자 클래스로 해석돼
// 아무 라우트에도 맞지 않는다 — .next/server/app/.../route.js.nft.json에서 확인).
const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/api/share/pdf": pdfRuntimeFiles,
  },
};

export default nextConfig;
