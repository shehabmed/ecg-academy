import { NextResponse } from "next/server";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getCurrentUser } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { s3, storageBucket } from "@/lib/storage";

const IMAGE_KEY = /^lesson-images\/[0-9a-f-]+\.(png|jpg|gif|webp)$/i;

const notFound = () =>
  NextResponse.json({ error: "Картинка не найдена" }, { status: 404 });

// Администратор видит любую картинку (нужно для предпросмотра).
// Остальные — только картинку из урока опубликованного курса, к которому есть доступ.
// Бесплатные курсы открыты и без входа, как и текст урока.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const key = searchParams.get("key") ?? "";

  if (!IMAGE_KEY.test(key)) return notFound();

  const user = await getCurrentUser();

  if (user?.role !== "ADMIN") {
    const lessonId = searchParams.get("lesson");
    if (!lessonId) return notFound();

    const lesson = await prisma.lesson.findUnique({
      where: { id: lessonId },
      include: { course: true },
    });

    if (
      !lesson ||
      lesson.course.status !== "PUBLISHED" ||
      !(lesson.contentRu?.includes(key) || lesson.contentEn?.includes(key))
    ) {
      return notFound();
    }

    const isFree = lesson.course.isFree || Number(lesson.course.price) <= 0;

    if (!isFree) {
      const access =
        user &&
        (await prisma.courseAccess.findUnique({
          where: {
            userId_courseId: { userId: user.id, courseId: lesson.courseId },
          },
        }));

      if (!access) {
        return NextResponse.json(
          { error: "Нет доступа к этому курсу" },
          { status: 403 }
        );
      }
    }
  }

  try {
    const url = await getSignedUrl(
      s3,
      new GetObjectCommand({ Bucket: storageBucket, Key: key }),
      { expiresIn: 3600 }
    );

    const response = NextResponse.redirect(url, 302);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return NextResponse.json(
      { error: "Не удалось получить картинку" },
      { status: 500 }
    );
  }
}
