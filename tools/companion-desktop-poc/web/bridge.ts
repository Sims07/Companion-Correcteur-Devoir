export const MAX_PDF_BYTES = 20 * 1024 * 1024;
export const MAX_CHUNK_BYTES = 256 * 1024;
export type PDFMetadata = { id: string; size: number; pages: number; sha256: string };
export type ReceivedPDF = PDFMetadata & { file: Blob };
export type BridgeReport = { id: string; size: number; pages: number; sha256: string; storage: string };

export function validateMetadata(meta: PDFMetadata): void {
  if (!/^[a-f0-9-]{36}$/i.test(meta.id) ||
      !Number.isInteger(meta.size) || meta.size <= 0 || meta.size > MAX_PDF_BYTES ||
      !Number.isInteger(meta.pages) || meta.pages < 1 || meta.pages > 20 ||
      !/^[a-f0-9]{64}$/.test(meta.sha256)) {
    throw new Error('Métadonnées PDF invalides.');
  }
}
export async function sha256(bytes: BufferSource): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
}

export class PDFAssembler {
  private metadata?: PDFMetadata;
  private chunks: Uint8Array<ArrayBuffer>[] = [];
  private total = 0;
  begin(meta: PDFMetadata) {
    validateMetadata(meta);
    this.clear();
    this.metadata = meta;
  }
  push(id: string, index: number, encoded: string) {
    if (!this.metadata || id !== this.metadata.id || index !== this.chunks.length ||
        typeof encoded !== 'string' || encoded.length > Math.ceil(MAX_CHUNK_BYTES / 3) * 4) {
      this.clear();
      throw new Error('Bloc inattendu.');
    }
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    if (bytes.length === 0 || bytes.length > MAX_CHUNK_BYTES || this.total + bytes.length > this.metadata.size) {
      this.clear();
      throw new Error('Taille de bloc invalide.');
    }
    this.chunks.push(bytes);
    this.total += bytes.length;
  }
  async finish(id: string): Promise<ReceivedPDF> {
    const meta = this.metadata;
    if (!meta || meta.id !== id || this.total !== meta.size) {
      this.clear();
      throw new Error('Transfert PDF incomplet.');
    }
    try {
      const file = new Blob(this.chunks, { type: 'application/pdf' });
      const bytes = await file.arrayBuffer();
      const magic = new TextDecoder().decode(bytes.slice(0, 5));
      if (magic !== '%PDF-' || await sha256(bytes) !== meta.sha256) throw new Error('Intégrité du PDF incorrecte.');
      return { ...meta, file };
    } finally { this.clear(); }
  }
  clear() { this.metadata = undefined; this.chunks = []; this.total = 0; }
}
