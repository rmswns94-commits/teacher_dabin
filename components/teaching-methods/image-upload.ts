"use client";

import { createClient } from "@/lib/supabase/client";
import { TEACHING_METHOD_IMAGE_BUCKET } from "@/lib/validation/teaching-methods";

// 수업 방식 이미지 업로드 (브라우저 → 비공개 Storage).
// - 올리기 전에 긴 변 1600px로 줄이고 WebP(안 되면 JPEG)로 바꾼다 — iPad 사진도 수백 KB로.
//   GIF는 움직임이 깨지지 않게 그대로 올린다.
// - 경로: {학원 id}/{uuid}.{확장자} — Storage RLS가 현재 학원 폴더만 허용한다.

const MAX_SIDE = 1600;
const MAX_BYTES = 5 * 1024 * 1024;

export type UploadedImage = {
  path: string;
  previewUrl: string;
  width: number;
  height: number;
};

function extensionOf(type: string) {
  if (type === "image/webp") return "webp";
  if (type === "image/png") return "png";
  if (type === "image/gif") return "gif";
  return "jpg";
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
}

async function compress(file: Blob): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  if (file.type === "image/gif") {
    bitmap.close();
    return { blob: file, width, height };
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    return { blob: file, width, height };
  }
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  // Safari 일부 버전은 WebP 인코딩을 못 해 PNG로 돌려준다 → 그땐 JPEG
  const webp = await canvasToBlob(canvas, "image/webp", 0.82);
  if (webp && webp.type === "image/webp") {
    return { blob: webp, width, height };
  }
  const jpeg = await canvasToBlob(canvas, "image/jpeg", 0.85);
  return { blob: jpeg ?? file, width, height };
}

export async function uploadTeachingImage(
  file: Blob,
  workspaceId: string,
  // 이미 줄여 둔 파일(노션 가져오기용 WebP)은 다시 인코딩하지 않는다
  options: { skipCompress?: boolean } = {},
): Promise<UploadedImage> {
  if (!file.type.startsWith("image/")) {
    throw new Error("이미지 파일만 올릴 수 있어요.");
  }

  let prepared: { blob: Blob; width: number; height: number };
  try {
    prepared = options.skipCompress ? { blob: file, width: 0, height: 0 } : await compress(file);
  } catch {
    throw new Error("이미지를 읽지 못했어요. 다른 파일로 시도해주세요.");
  }

  if (prepared.blob.size > MAX_BYTES) {
    throw new Error("이미지가 너무 커요. 5MB 이하로 올려주세요.");
  }

  const type = prepared.blob.type || "image/jpeg";
  const path = `${workspaceId}/${crypto.randomUUID()}.${extensionOf(type)}`;
  const supabase = createClient();
  const { error } = await supabase.storage
    .from(TEACHING_METHOD_IMAGE_BUCKET)
    .upload(path, prepared.blob, { contentType: type, cacheControl: "31536000", upsert: false });

  if (error) {
    throw new Error(
      /bucket|not found/i.test(error.message)
        ? "이미지 저장소가 아직 준비되지 않았어요. migration(20261216000002_create_teaching_methods.sql)을 적용해 주세요."
        : "이미지를 올리지 못했어요. 다시 시도해주세요.",
    );
  }

  return {
    path,
    previewUrl: URL.createObjectURL(prepared.blob),
    width: prepared.width,
    height: prepared.height,
  };
}

// 저장하지 않고 취소한 편집에서 올렸던 파일 정리 (실패해도 조용히 둔다)
export async function removeTeachingImages(paths: string[]) {
  if (paths.length === 0) {
    return;
  }
  try {
    await createClient().storage.from(TEACHING_METHOD_IMAGE_BUCKET).remove(paths);
  } catch {
    // 남은 파일은 용량만 차지한다
  }
}
