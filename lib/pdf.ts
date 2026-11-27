import "server-only";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef } from "pdf-lib";
import sharp from "sharp";

/**
 * ScanSnapのPDFから、各ページに埋め込まれたJPEG画像を取り出す。
 * ScanSnapのカラーPDFは1ページ=1枚のJPEGなので、描画せずにそのまま取り出せる。
 * 取り出せなかったページは null。
 */
export async function extractPageImages(pdf: Uint8Array): Promise<(Buffer | null)[]> {
  const doc = await PDFDocument.load(pdf, { ignoreEncryption: true, updateMetadata: false });
  const results: (Buffer | null)[] = [];

  for (const page of doc.getPages()) {
    const candidates: { bytes: Uint8Array; size: number }[] = [];

    const collect = (resources: PDFDict | undefined, depth: number) => {
      if (!resources || depth > 2) return;
      const xobjects = resources.lookupMaybe(PDFName.of("XObject"), PDFDict);
      if (!xobjects) return;
      for (const [, value] of xobjects.entries()) {
        const obj = value instanceof PDFRef ? doc.context.lookup(value) : value;
        if (!(obj instanceof PDFRawStream)) continue;
        const subtype = obj.dict.get(PDFName.of("Subtype"));
        if (subtype === PDFName.of("Form")) {
          collect(obj.dict.lookupMaybe(PDFName.of("Resources"), PDFDict), depth + 1);
          continue;
        }
        if (subtype !== PDFName.of("Image")) continue;
        const filter = obj.dict.lookup(PDFName.of("Filter"));
        const filters =
          filter instanceof PDFArray
            ? filter.asArray().map((f) => f.toString())
            : filter
              ? [filter.toString()]
              : [];
        if (filters.length === 1 && filters[0] === "/DCTDecode") {
          candidates.push({ bytes: obj.contents, size: obj.contents.length });
        }
      }
    };

    collect(page.node.Resources(), 0);

    if (candidates.length === 0) {
      results.push(null);
      continue;
    }
    const best = candidates.sort((a, b) => b.size - a.size)[0];
    const rotation = ((page.getRotation().angle % 360) + 360) % 360;
    try {
      let img = sharp(Buffer.from(best.bytes)).rotate(); // EXIFの向きを反映
      if (rotation) img = img.rotate(rotation);
      // 表示用に長辺1600pxへ揃える
      results.push(
        await img
          .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
          .jpeg({ quality: 85, mozjpeg: true })
          .toBuffer(),
      );
    } catch {
      results.push(null);
    }
  }
  return results;
}

export async function makeThumbnail(jpeg: Buffer): Promise<Buffer> {
  return sharp(jpeg)
    .resize({ width: 360, height: 360, fit: "inside" })
    .jpeg({ quality: 75, mozjpeg: true })
    .toBuffer();
}
