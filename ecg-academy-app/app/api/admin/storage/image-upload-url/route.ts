import { NextResponse } from "next/server";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "crypto";
import { getCurrentUser } from "@/lib/auth";
import { s3, storageBucket } from "@/lib/storage";

const MAX_IMAGE_SIZE = 20 * 1024 * 1024;

const EXTENSIONS = new Map([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/gif", "gif"],
  ["image/webp", "webp"],
]);

export async function POST(request: Request) {
  const admin = await getCurrentUser();

  if (!admin || admin.role !== "ADMIN") {
    return NextResponse.json({ error: "Доступ запрещён" }, { status: 403 });
  }

  try {
    const body = await request.json();
    const extension = EXTENSIONS.get(body.contentType);

    if (
      !extension ||
      !Number.isInteger(body.size) ||
      body.size <= 0 ||
      body.size > MAX_IMAGE_SIZE
    ) {
      return NextResponse.json(
        { error: "Нужна картинка PNG, JPG, GIF или WEBP не более 20 МБ" },
        { status: 400 }
      );
    }

    const key = `lesson-images/${randomUUID()}.${extension}`;

    const command = new PutObjectCommand({
      Bucket: storageBucket,
      Key: key,
      ContentType: body.contentType,
    });

    const uploadUrl = await getSignedUrl(s3, command, { expiresIn: 600 });

    return NextResponse.json({ uploadUrl, key });
  } catch {
    return NextResponse.json(
      { error: "Не удалось подготовить загрузку картинки" },
      { status: 500 }
    );
  }
}
