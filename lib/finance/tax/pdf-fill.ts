import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { PDFDocument, rgb } from "pdf-lib";
import JSZip from "jszip";
import type { TaxComputation, TaxFilerIdentity, WorkpaperLine } from "./types";
import { blankDir, blankFilePath, catalogEntryForForm, formSlug, pdfMatchesTaxYear } from "./form-catalog";
import { loadYearBindings } from "./form-bindings";
import { loadSpinePack, reconcileWorkpapers, type ReconcileResult } from "./form-specs";

export type PdfFieldBinding = { form: string; line: string; pdfField: string };
export const PDF_FIELD_BINDINGS: PdfFieldBinding[] = [];
export type FilledPacketFile = {
  fileName: string;
  form: string;
  jurisdiction: string;
  bytes: Uint8Array;
  usedOfficialBlank: boolean;
};
export type FillPacketResult = {
  files: FilledPacketFile[];
  formStatus: {
    form: string; jurisdiction: string; usedOfficialBlank: boolean;
    boundLineCount: number; unboundLineCount: number;
  }[];
  fetchNotes: string[];
  reconcile: ReconcileResult | null;
  clean: boolean;
};

export function workpapersForPdf(workpapers: WorkpaperLine[], year?: number) {
  const pack = year ? loadYearBindings(year) : null;
  return workpapers.map((w) => {
    const field = pack?.verifiedSha256?.[w.form] ? pack.forms[w.form]?.[`line.${w.line}`] : null;
    const pdfField = typeof field === "string" ? field : field?.type === "text" ? field.field : null;
    return { ...w, binding: pdfField ? { form: w.form, line: w.line, pdfField } : undefined };
  });
}

export function formsInPacket(computation: TaxComputation) {
  return computation.forms.map(({ form, jurisdiction, lineCount }) =>
    ({ form, jurisdiction, lineCount, slug: formSlug(form) }));
}

/** All or nothing. No generated substitutes, network fallback, or taxpayer IDs
 * on draft pages. A curated field list alone does not certify a year. */
export async function fillReturnPacket(opts: {
  computation: TaxComputation; filer: TaxFilerIdentity | null; skipFetch?: boolean;
}): Promise<FillPacketResult> {
  const { year, planning, workpapers, forms } = opts.computation;
  const bindings = loadYearBindings(year);
  const pack = loadSpinePack(year);
  const reconcile = pack ? reconcileWorkpapers(workpapers, pack) : null;
  const block = (reason: string): FillPacketResult =>
    ({ files: [], formStatus: [], fetchNotes: [reason], reconcile, clean: false });
  if (!bindings?.verifiedSha256 || bindings.year !== year || pack?.year !== year) {
    return block(`Draft unavailable: no verified ${year} form packet.`);
  }
  if (!reconcile?.ok || planning?.status !== "estimate" || planning.year !== year ||
    planning.missingInputs.length || !forms.length || !forms.some((f) => f.form === "1040")) {
    return block("Draft requires a supported, reconciled calculation and complete inputs.");
  }
  const rows = workpapersForPdf(workpapers, year);
  if (rows.some((row) => !row.binding || !pack.lines.some((spec) =>
    spec.form === row.form && spec.lineId === row.line))) {
    return block("Draft contains unverified lines.");
  }
  const files: FilledPacketFile[] = [];
  const formStatus: FillPacketResult["formStatus"] = [];
  let count = 0;
  for (const { form, jurisdiction, lineCount } of forms) {
    const entry = catalogEntryForForm(form);
    const lines = rows.filter((row) => row.form === form && row.jurisdiction === jurisdiction);
    const digest = bindings.verifiedSha256[form];
    if (!entry || entry.jurisdiction !== jurisdiction || !digest || !lines.length ||
      lines.length !== lineCount || files.some((file) => file.form === form) ||
      new Set(lines.map((line) => line.binding!.pdfField)).size !== lineCount) {
      return block(`Unverified form or inconsistent fields: ${form}.`);
    }
    try {
      const bytes = await readFile(blankFilePath(year, entry));
      if (pdfMatchesTaxYear(bytes, year).detected !== year ||
        createHash("sha256").update(bytes).digest("hex") !== digest) {
        return block(`Official blank for ${form} is not verified for ${year}.`);
      }
      const pdf = await PDFDocument.load(bytes);
      const fields = pdf.getForm();
      for (const line of lines) {
        fields.getTextField(line.binding!.pdfField).setText((line.amountCents / 100).toFixed(2));
      }
      fields.flatten();
      for (const page of pdf.getPages()) {
        page.drawText("DRAFT - NOT FOR FILING", { x: 30, y: 20, size: 14, color: rgb(0.8, 0, 0) });
      }
      files.push({ fileName: `${year}-${jurisdiction}-${formSlug(form)}-draft.pdf`, form, jurisdiction,
        bytes: await pdf.save(), usedOfficialBlank: true });
      count += lineCount;
      formStatus.push({ form, jurisdiction, boundLineCount: lineCount, unboundLineCount: 0, usedOfficialBlank: true });
    } catch {
      return block(`Missing or incompatible official blank: ${form}.`);
    }
  }
  return count === rows.length ? { files, formStatus, fetchNotes: [], reconcile, clean: true }
    : block("Unreconciled form packet.");
}

export async function zipReturnPacket(files: FilledPacketFile[]): Promise<Uint8Array> {
  if (!files.length || files.some((f) => !f.usedOfficialBlank)) throw new Error("No verified draft packet.");
  const zip = new JSZip();
  for (const f of files) zip.file(f.fileName, f.bytes);
  return zip.generateAsync({ type: "uint8array" });
}

export async function listBlankPdfs(year: number): Promise<string[]> {
  const names = await readdir(blankDir(year)).catch(() => []);
  return names.filter((n) => n.toLowerCase().endsWith(".pdf"));
}

export { listBlankPresence } from "./fetch-forms";
