import type { ReactNode } from "react";

const IMAGE_KEY = /^lesson-images\/[0-9a-f-]+\.(png|jpg|gif|webp)$/i;

function inline(text: string, lessonId?: string): ReactNode[] {
  return text.split(/(!\[\]\([^)\s]+\)|\*\*.+?\*\*)/g).map((part, i) => {
    const key = /^!\[\]\(([^)\s]+)\)$/.exec(part)?.[1];
    if (key && IMAGE_KEY.test(key)) {
      const query = new URLSearchParams({ key });
      if (lessonId) query.set("lesson", lessonId);
      return (
        // Ссылка на картинку временная и требует авторизации, поэтому обычный img.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={i}
          src={`/api/lesson-images?${query}`}
          alt="Иллюстрация к уроку"
          className="mx-auto my-3 block h-auto max-w-full rounded-lg bg-white"
        />
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={i}>{inline(part.slice(2, -2), lessonId)}</strong>;
    }
    return part;
  });
}

export default function LessonContent({
  content,
  lessonId,
}: {
  content: string;
  lessonId?: string;
}) {
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;

  const take = (pattern: RegExp) => {
    const found: string[] = [];
    while (i < lines.length && pattern.test(lines[i])) found.push(lines[i++]);
    return found;
  };

  while (i < lines.length) {
    const line = lines[i];
    const key = i;
    const heading = /^(##?) (.+)$/.exec(line);

    if (heading) {
      i++;
      const Tag = heading[1] === "#" ? "h4" : "h5";
      blocks.push(
        <Tag key={key} className={`font-semibold text-white ${Tag === "h4" ? "text-2xl" : "text-lg"}`}>
          {inline(heading[2], lessonId)}
        </Tag>
      );
    } else if (/^- /.test(line)) {
      blocks.push(
        <ul key={key} className="list-disc pl-6">
          {take(/^- /).map((item, n) => (
            <li key={n}>{inline(item.slice(2), lessonId)}</li>
          ))}
        </ul>
      );
    } else if (/^\d+\. /.test(line)) {
      blocks.push(
        <ol key={key} start={parseInt(line, 10)} className="list-decimal pl-6">
          {take(/^\d+\. /).map((item, n) => (
            <li key={n}>{inline(item.replace(/^\d+\. /, ""), lessonId)}</li>
          ))}
        </ol>
      );
    } else if (/^\|.*\|$/.test(line)) {
      blocks.push(
        <div key={key} className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <tbody>
              {take(/^\|.*\|$/).map((row, r) => (
                <tr key={r}>
                  {row.slice(1, -1).split("|").map((cell, c) => (
                    <td key={c} className="border border-white/20 p-2 align-top">
                      {inline(cell.trim(), lessonId)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    } else if (!line.trim()) {
      i++;
    } else {
      i++;
      const rest = take(/^(?!##? |- |\d+\. |\|.*\|$).*\S/);
      blocks.push(
        <p key={key} className="whitespace-pre-wrap">
          {inline([line, ...rest].join("\n"), lessonId)}
        </p>
      );
    }
  }

  return <div className="mt-5 space-y-4 break-words leading-8 text-slate-300">{blocks}</div>;
}
