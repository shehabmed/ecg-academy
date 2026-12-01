// Разбор .docx прямо в браузере, без дополнительных библиотек.
// Результат: простая разметка (заголовки, списки, таблицы, **жирный**, картинки).

export type UploadImage = (data: Blob) => Promise<string>;

const IMAGE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

async function unzip(buffer: ArrayBuffer) {
  const view = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("Это не файл Word (.docx).");

  const entries = new Map<string, { method: number; data: Uint8Array<ArrayBuffer> }>();
  const decoder = new TextDecoder();
  let offset = view.getUint32(end + 16, true);

  for (let i = 0; i < view.getUint16(end + 10, true); i++) {
    const method = view.getUint16(offset + 10, true);
    const size = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const local = view.getUint32(offset + 42, true);
    const name = decoder.decode(new Uint8Array(buffer, offset + 46, nameLength));
    const start =
      local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    entries.set(name, { method, data: new Uint8Array(buffer, start, size) });
    offset +=
      46 + nameLength + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
  }

  return async (name: string): Promise<Blob | null> => {
    const entry = entries.get(name);
    if (!entry) return null;
    const blob = new Blob([entry.data]);
    if (entry.method === 0) return blob;
    const stream = blob.stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Response(stream).blob();
  };
}

const all = (node: Document | Element, name: string) =>
  Array.from(node.getElementsByTagNameNS("*", name));
const child = (node: Element | undefined, name: string) =>
  node && Array.from(node.children).find((item) => item.localName === name);
const attr = (node: Element | undefined, name: string) =>
  node && Array.from(node.attributes).find((item) => item.localName === name)?.value;

export async function importDocx(file: Blob, uploadImage: UploadImage) {
  const read = await unzip(await file.arrayBuffer());
  const xml = async (name: string) => {
    const blob = await read(name);
    return blob
      ? new DOMParser().parseFromString(await blob.text(), "application/xml")
      : null;
  };

  const document = await xml("word/document.xml");
  const body = document && all(document, "body")[0];
  if (!body) throw new Error("Это не файл Word (.docx).");

  const targets = new Map<string, string>();
  const rels = await xml("word/_rels/document.xml.rels");
  for (const rel of rels ? all(rels, "Relationship") : []) {
    targets.set(rel.getAttribute("Id")!, rel.getAttribute("Target")!);
  }

  const styles = new Map<string, Element>();
  const stylesXml = await xml("word/styles.xml");
  for (const style of stylesXml ? all(stylesXml, "style") : []) {
    styles.set(attr(style, "styleId")!, style);
  }

  const numbering = await xml("word/numbering.xml");
  const listFormat = (numId: string, level: string) => {
    if (!numbering) return "bullet";
    const num = all(numbering, "num").find((n) => attr(n, "numId") === numId);
    const abstractId = attr(child(num, "abstractNumId"), "val");
    const abstract = all(numbering, "abstractNum").find(
      (n) => attr(n, "abstractNumId") === abstractId
    );
    const lvl = abstract && all(abstract, "lvl").find((n) => attr(n, "ilvl") === level);
    return attr(child(lvl, "numFmt"), "val") ?? "bullet";
  };

  const uploaded = new Map<string, string>();
  const counters = new Map<string, number>();
  const warnings = new Set<string>();
  let images = 0;

  async function image(id: string | undefined) {
    const target = id && targets.get(id);
    if (!target) return "";
    const path = target.startsWith("/") ? target.slice(1) : `word/${target}`;
    const extension = path.split(".").pop()!.toLowerCase();
    const type = IMAGE_TYPES[extension];
    const data = await read(path);
    if (!type || !data) {
      warnings.add(
        `Картинка формата ${extension.toUpperCase()} пропущена. Вставьте её в Word как PNG или JPG.`
      );
      return "";
    }
    let key = uploaded.get(path);
    if (!key) {
      key = await uploadImage(new Blob([data], { type }));
      uploaded.set(path, key);
    }
    images++;
    return `![](${key})`;
  }

  async function inline(node: Element, useBold: boolean) {
    const parts: { text: string; bold: boolean }[] = [];
    async function walk(element: Element, bold: boolean) {
      for (const item of Array.from(element.children)) {
        const name = item.localName;
        // Fallback дублирует содержимое, pPr и rPr — только оформление.
        if (name === "Fallback" || name === "pPr" || name === "rPr") continue;
        if (name === "r") {
          const b = child(child(item, "rPr"), "b");
          const value = attr(b, "val");
          await walk(item, Boolean(b) && value !== "0" && value !== "false");
        } else if (name === "t") {
          parts.push({ text: item.textContent ?? "", bold });
        } else if (name === "tab" || name === "br" || name === "cr") {
          parts.push({ text: " ", bold });
        } else if (name === "blip" || name === "imagedata") {
          const markup = await image(attr(item, name === "blip" ? "embed" : "id"));
          if (markup) parts.push({ text: markup, bold: false });
        } else if (name === "p") {
          parts.push({ text: " ", bold: false });
          await walk(item, bold);
        } else {
          await walk(item, bold);
        }
      }
    }
    await walk(node, false);

    const merged: typeof parts = [];
    for (const part of parts) {
      const last = merged[merged.length - 1];
      if (last && last.bold === part.bold) last.text += part.text;
      else merged.push({ ...part });
    }
    return merged
      .map(({ text, bold }) =>
        useBold && bold && text.trim()
          ? text.replace(/^(\s*)(.*?)(\s*)$/, "$1**$2**$3")
          : text
      )
      .join("")
      .trim();
  }

  const blocks: { text: string; list: boolean }[] = [];

  async function paragraph(node: Element) {
    const properties = child(node, "pPr");
    const style = styles.get(attr(child(properties, "pStyle"), "val") ?? "");
    const styleName = attr(child(style, "name"), "val")?.toLowerCase() ?? "";
    const heading = styleName === "title" ? 1 : Number(/^heading (\d)/.exec(styleName)?.[1] ?? 0);
    const numPr = child(properties, "numPr") ?? child(child(style, "pPr"), "numPr");
    const numId = attr(child(numPr, "numId"), "val");

    const text = await inline(node, !heading);
    if (!text) return;

    if (heading) {
      blocks.push({ text: `${heading === 1 ? "#" : "##"} ${text}`, list: false });
    } else if (numId && numId !== "0") {
      const level = attr(child(numPr, "ilvl"), "val") ?? "0";
      let marker = "-";
      if (listFormat(numId, level) !== "bullet") {
        const id = `${numId}:${level}`;
        counters.set(id, (counters.get(id) ?? 0) + 1);
        marker = `${counters.get(id)}.`;
      }
      blocks.push({ text: `${marker} ${text}`, list: true });
    } else {
      blocks.push({ text, list: false });
    }
  }

  async function table(node: Element) {
    const rows: string[] = [];
    for (const row of Array.from(node.children).filter((n) => n.localName === "tr")) {
      const cells: string[] = [];
      for (const cell of Array.from(row.children).filter((n) => n.localName === "tc")) {
        cells.push((await inline(cell, true)).replace(/\|/g, "¦"));
      }
      rows.push(`| ${cells.join(" | ")} |`);
    }
    if (rows.length) blocks.push({ text: rows.join("\n"), list: false });
  }

  async function walkBlocks(node: Element) {
    for (const item of Array.from(node.children)) {
      if (item.localName === "p") await paragraph(item);
      else if (item.localName === "tbl") await table(item);
      else await walkBlocks(item);
    }
  }

  await walkBlocks(body);

  const content = blocks
    .map((block, i) =>
      i === 0 ? block.text : (block.list && blocks[i - 1].list ? "\n" : "\n\n") + block.text
    )
    .join("");

  return { content, images, warnings: Array.from(warnings) };
}
