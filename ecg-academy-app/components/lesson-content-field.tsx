"use client";

import { useEffect, useRef, useState } from "react";
import { importDocx } from "@/lib/docx-import";
import LessonContent from "./lesson-content";

const MAX_LENGTH = 50000;

async function uploadImage(data: Blob) {
  const response = await fetch("/api/admin/storage/image-upload-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contentType: data.type, size: data.size }),
  });
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error || "Не удалось подготовить загрузку картинки.");
  }
  const upload = await fetch(result.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": data.type },
    body: data,
  });
  if (!upload.ok) throw new Error("Не удалось загрузить картинку в хранилище.");
  return result.key as string;
}

export default function LessonContentField({
  name,
  label,
  defaultValue = "",
}: {
  name: string;
  label: string;
  defaultValue?: string;
}) {
  const [value, setValue] = useState(defaultValue);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const textarea = useRef<HTMLTextAreaElement>(null);

  // Не даём сохранить урок, пока идёт импорт или текст слишком длинный.
  useEffect(() => {
    textarea.current?.setCustomValidity(
      busy
        ? "Подождите, идёт импорт файла."
        : value.length > MAX_LENGTH
          ? "Текст длиннее 50 000 символов. Разделите урок."
          : ""
    );
  }, [busy, value]);

  async function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (value.trim() && !window.confirm("Заменить текущий текст содержимым файла?")) return;

    setBusy(true);
    setMessage("Импортируем файл...");
    try {
      const result = await importDocx(file, uploadImage);
      setValue(result.content);
      setMessage(
        [`Импортировано. Картинок: ${result.images}.`, ...result.warnings].join(" ")
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Не удалось прочитать файл.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <label className="mb-2 block text-sm">{label}</label>
      <label className="mb-2 block text-xs text-slate-400">
        Импорт из Word (.docx):{" "}
        <input type="file" accept=".docx" disabled={busy} onChange={handleFile} />
      </label>
      {message && <p className="mb-2 text-sm text-cyan-300">{message}</p>}
      <textarea
        ref={textarea}
        name={name}
        rows={8}
        value={value}
        readOnly={busy}
        onChange={(event) => setValue(event.target.value)}
        className="w-full rounded-xl border border-white/10 bg-slate-900 p-3 text-white outline-none focus:border-cyan-400"
      />
      <p className="mt-1 text-xs text-slate-500">
        {value.length} / {MAX_LENGTH} символов
      </p>
      {value.trim() && (
        <details className="mt-2 rounded-xl border border-white/10 p-3">
          <summary className="cursor-pointer text-sm">Предпросмотр</summary>
          <LessonContent content={value} />
        </details>
      )}
    </div>
  );
}
