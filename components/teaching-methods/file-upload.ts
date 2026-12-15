"use client";

import { createClient, getSupabaseEnv } from "@/lib/supabase/client";
import {
  TM_FILE_MAX_BYTES,
  TM_FILE_TYPES,
  fileExtensionOf,
  formatFileSize,
} from "@/lib/teaching-methods/file-types";
import { TEACHING_METHOD_FILE_BUCKET, TM_FILE_NAME_MAX } from "@/lib/validation/teaching-methods";

// 노트 첨부 파일 업로드 (브라우저 → 비공개 Storage, 서버를 거치지 않는다 — Vercel 요청 크기 한도 4.5MB 회피).
// - 경로: {학원 id}/{uuid}.{확장자} — Storage RLS가 현재 학원 폴더만 허용한다.
// - 원래 파일 이름은 경로에 넣지 않는다 (Storage 키에 한글을 쓸 수 없다) → 블록에 저장하고 다운로드할 때 붙인다.
// - 큰 파일(최대 50MB)도 진행률을 보여 주려고 supabase-js 대신 XHR로 Storage REST API에 직접 올린다.

export type UploadedFile = {
  path: string;
  name: string;
  size: number;
};

export const FILE_TYPES_HINT = "한글·워드·엑셀·파워포인트·PDF·텍스트·압축(zip)·사진·소리·영상";

// 올리기 전에 확인 — 문제가 있으면 안내 문장, 없으면 null
export function checkUploadableFile(file: File): string | null {
  if (!fileExtensionOf(file.name)) {
    return `"${file.name}"은(는) 올릴 수 없는 형식이에요. (${FILE_TYPES_HINT})`;
  }
  if (file.size === 0) {
    return `"${file.name}"은(는) 빈 파일이에요.`;
  }
  if (file.size > TM_FILE_MAX_BYTES) {
    return `"${file.name}"(${formatFileSize(file.size)})은(는) 너무 커요. 한 파일에 ${formatFileSize(TM_FILE_MAX_BYTES)}까지 올릴 수 있어요.`;
  }
  return null;
}

function uploadErrorMessage(status: number, body: string, name: string) {
  let message = "";
  try {
    const parsed = JSON.parse(body) as { message?: string; error?: string };
    message = `${parsed.error ?? ""} ${parsed.message ?? ""}`;
  } catch {
    message = body;
  }
  if (/bucket not found/i.test(message)) {
    return "파일 저장소가 아직 준비되지 않았어요. 잠시 후 다시 시도하고, 계속되면 관리자에게 알려 주세요.";
  }
  if (status === 413 || /too large|exceeded the maximum/i.test(message)) {
    return `"${name}"이(가) 너무 커요. 한 파일에 ${formatFileSize(TM_FILE_MAX_BYTES)}까지 올릴 수 있어요.`;
  }
  if (/mime type|invalid_mime_type/i.test(message)) {
    return `"${name}"은(는) 올릴 수 없는 형식이에요. (${FILE_TYPES_HINT})`;
  }
  if (status === 401 || status === 403) {
    return "로그인이 만료됐어요. 새로고침한 뒤 다시 올려주세요.";
  }
  return `"${name}"을(를) 올리지 못했어요. 인터넷 연결을 확인하고 다시 시도해주세요.`;
}

export async function uploadTeachingFile(
  file: File,
  workspaceId: string,
  onProgress: (ratio: number) => void,
): Promise<UploadedFile> {
  const problem = checkUploadableFile(file);
  const ext = fileExtensionOf(file.name);
  if (problem || !ext) {
    throw new Error(problem ?? "올릴 수 없는 파일이에요.");
  }

  const { url, key } = getSupabaseEnv();
  const { data } = await createClient().auth.getSession();
  const token = data.session?.access_token;
  if (!url || !key || !token) {
    // 로그인이 풀렸거나, 앱 둘러보기 링크(보기 전용)로 들어온 사람
    throw new Error("로그인한 상태에서만 파일을 올릴 수 있어요. (둘러보기 링크에서는 올릴 수 없어요)");
  }

  const path = `${workspaceId}/${crypto.randomUUID()}.${ext}`;

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${url}/storage/v1/object/${TEACHING_METHOD_FILE_BUCKET}/${path}`);
    xhr.setRequestHeader("authorization", `Bearer ${token}`);
    xhr.setRequestHeader("apikey", key);
    xhr.setRequestHeader("x-upsert", "false");
    // 브라우저가 붙이는 type은 기기마다 다르다(한글은 빈 값일 때도) — 확장자로 정한 값을 쓴다
    xhr.setRequestHeader("content-type", TM_FILE_TYPES[ext].mime);
    xhr.setRequestHeader("cache-control", "max-age=3600");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(Math.min(1, event.loaded / event.total));
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1);
        resolve();
      } else {
        reject(new Error(uploadErrorMessage(xhr.status, xhr.responseText, file.name)));
      }
    };
    xhr.onerror = () => reject(new Error(uploadErrorMessage(0, "", file.name)));
    xhr.send(file);
  });

  return { path, name: shortenFileName(file.name.trim()), size: file.size };
}

// 블록 이름 칸 한도(200자)를 넘는 긴 이름은 확장자를 살려 줄인다
function shortenFileName(name: string) {
  if (name.length <= TM_FILE_NAME_MAX) {
    return name;
  }
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot) : "";
  return `${name.slice(0, TM_FILE_NAME_MAX - ext.length - 1)}…${ext}`;
}

// 저장하지 않고 취소한 편집에서 올렸던 파일 정리 (실패해도 조용히 둔다)
export async function removeTeachingFiles(paths: string[]) {
  if (paths.length === 0) {
    return;
  }
  try {
    await createClient().storage.from(TEACHING_METHOD_FILE_BUCKET).remove(paths);
  } catch {
    // 남은 파일은 용량만 차지한다
  }
}
