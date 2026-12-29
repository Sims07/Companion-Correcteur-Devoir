// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { getDocumentMock } = vi.hoisted(() => ({
  getDocumentMock: vi.fn(),
}));

vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  GlobalWorkerOptions: {},
  getDocument: (...args: unknown[]) => getDocumentMock(...args),
}));

import { eraseTeacherAnnotationColor, prepareLocalFiles, rotateLocalImage } from '../src/correction/adapters/files/localFiles.ts';

describe('prepareLocalFiles', () => {
  beforeEach(() => {
    getDocumentMock.mockReset();
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 7, height: 7, close: vi.fn() }));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: vi.fn(), translate: vi.fn(), rotate: vi.fn(), fillRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,YmlvbG9neQ==');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('returns an empty list when no files were selected', async () => {
    await expect(prepareLocalFiles([])).resolves.toEqual([]);
  });

  it('rejects unsupported file formats before attempting to read them', async () => {
    const file = new File(['text'], 'notes.txt', { type: 'text/plain' });
    await expect(prepareLocalFiles([file])).rejects.toThrow('Format non pris en charge');
  });

  it('still rejects images larger than 15 MiB', async () => {
    const file = {
      name: 'too-large.png',
      type: 'image/png',
      size: 15 * 1024 * 1024 + 1,
    } as File;
    await expect(prepareLocalFiles([file])).rejects.toThrow('dépasse la limite de 15 Mo');
  });

  it('preserves JPEG bytes and the original MIME type without decoding or recompression', async () => {
    const file = new File(['original-jpeg-bytes'], 'copy.jpg', { type: 'image/jpeg' });
    const images = await prepareLocalFiles([file]);
    expect(images).toEqual([{
      mimeType: 'image/jpeg',
      fileName: 'copy.jpg',
      base64: btoa('original-jpeg-bytes'),
    }]);
    expect(createImageBitmap).not.toHaveBeenCalled();
    expect(HTMLCanvasElement.prototype.toDataURL).not.toHaveBeenCalled();
  });

  it('preserves PNG bytes and the original MIME type without decoding or resizing', async () => {
    const file = new File(['original-png-bytes'], 'diagram.png', { type: 'image/png' });
    const images = await prepareLocalFiles([file]);
    expect(images).toEqual([{
      mimeType: 'image/png',
      fileName: 'diagram.png',
      base64: btoa('original-png-bytes'),
    }]);
    expect(createImageBitmap).not.toHaveBeenCalled();
  });

  it('converts WebP to full-resolution PNG without lossy JPEG compression', async () => {
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 4000, height: 3000, close }));
    const drawImage = vi.fn();
    const createCanvas = vi.spyOn(document, 'createElement');
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,cG5n');

    const images = await prepareLocalFiles([new File(['webp'], 'large.webp', { type: 'image/webp' })]);

    expect(images[0]).toMatchObject({ mimeType: 'image/png', fileName: 'large.webp', base64: 'cG5n' });
    expect(drawImage).toHaveBeenCalledWith(expect.objectContaining({ width: 4000, height: 3000 }), 0, 0);
    const canvas = createCanvas.mock.results[0].value as HTMLCanvasElement;
    expect(canvas.width).toBe(4000);
    expect(canvas.height).toBe(3000);
    expect(HTMLCanvasElement.prototype.toDataURL).toHaveBeenCalledWith('image/png');
    expect(close).toHaveBeenCalledOnce();
  });

  it('rotates a working image clockwise to lossless PNG without resizing or mutating the source', async () => {
    const close = vi.fn();
    const bitmap = { width: 1200, height: 800, close };
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap));
    const createCanvas = vi.spyOn(document, 'createElement');
    const translate = vi.fn();
    const rotate = vi.fn();
    const drawImage = vi.fn();
    const fillRect = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ translate, rotate, drawImage, fillRect } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,dHVybmVk');

    const original = { mimeType: 'image/jpeg', base64: 'b3JpZ2luYWw=', fileName: 'diagram.jpg' };
    const rotated = await rotateLocalImage(original, 90);

    expect(rotated).toEqual({ mimeType: 'image/png', base64: 'dHVybmVk', fileName: 'diagram.jpg' });
    expect(original).toEqual({ mimeType: 'image/jpeg', base64: 'b3JpZ2luYWw=', fileName: 'diagram.jpg' });
    const canvas = createCanvas.mock.results[0].value as HTMLCanvasElement;
    expect(canvas.width).toBe(800);
    expect(canvas.height).toBe(1200);
    expect(fillRect).toHaveBeenCalledWith(0, 0, 800, 1200);
    expect(translate).toHaveBeenCalledWith(400, 600);
    expect(rotate).toHaveBeenCalledWith(Math.PI / 2);
    expect(drawImage).toHaveBeenCalledWith(bitmap, -600, -400);
    expect(HTMLCanvasElement.prototype.toDataURL).toHaveBeenCalledWith('image/png');
    expect(close).toHaveBeenCalledOnce();
  });

  it.each([180, 270] as const)('rotates a working image by %i degrees from the decoded original', async (degrees) => {
    const bitmap = { width: 1200, height: 800, close: vi.fn() };
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap));
    const rotate = vi.fn();
    const fillRect = vi.fn();
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ translate: vi.fn(), rotate, drawImage, fillRect } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,dHVybmVk');

    const result = await rotateLocalImage({ mimeType: 'image/png', base64: 'b3JpZ2luYWw=', fileName: 'page.png' }, degrees);

    expect(result.mimeType).toBe('image/png');
    expect(rotate).toHaveBeenCalledWith(degrees * Math.PI / 180);
    expect(fillRect).toHaveBeenCalledWith(0, 0, degrees === 180 ? 1200 : 800, degrees === 180 ? 800 : 1200);
    expect(bitmap.close).toHaveBeenCalledOnce();
  });

  it('removes selected professor ink locally while preserving black student handwriting', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 3, height: 3, close: vi.fn() }));
    const pixels = new Uint8ClampedArray(3 * 3 * 4);
    for (let index = 0; index < pixels.length; index += 4) {
      pixels[index] = 255; pixels[index + 1] = 255; pixels[index + 2] = 255; pixels[index + 3] = 255;
    }
    pixels.set([255, 0, 0, 255], 16);
    pixels.set([0, 0, 0, 255], 28);
    const putImageData = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillRect: vi.fn(), drawImage: vi.fn(), getImageData: vi.fn(() => ({ data: pixels })), putImageData,
    } as unknown as CanvasRenderingContext2D);
    const original = { mimeType: 'image/jpeg', base64: 'b3JpZ2luYWw=', fileName: 'copy.jpg' };
    const cleaned = await eraseTeacherAnnotationColor(original, 'red');
    expect(cleaned).toMatchObject({ mimeType: 'image/png', fileName: 'copy.jpg' });
    const processed = (putImageData.mock.calls[0][0] as { data: Uint8ClampedArray }).data;
    expect([...processed.slice(16, 20)]).toEqual([255, 255, 255, 255]);
    expect([...processed.slice(28, 32)]).toEqual([0, 0, 0, 255]);
    expect(original).toEqual({ mimeType: 'image/jpeg', base64: 'b3JpZ2luYWw=', fileName: 'copy.jpg' });
  });

  it('rejects PDFs larger than 50 MiB before decoding', async () => {
    const file = {
      name: 'too-large.PDF', type: '', size: 50 * 1024 * 1024 + 1,
    } as File;
    await expect(prepareLocalFiles([file])).rejects.toThrow('dépasse la limite de 50 Mo');
    expect(getDocumentMock).not.toHaveBeenCalled();
  });

  it.each([23.2, 50])('renders a %s MiB PDF to PNG and cleans up the loading task', async (size) => {
    const destroy = vi.fn().mockResolvedValue(undefined);
    const cleanup = vi.fn();
    const render = vi.fn().mockReturnValue({ promise: Promise.resolve() });
    const getPage = vi.fn().mockResolvedValue({
      getViewport: vi.fn((options: { scale: number }) => ({ width: 120 * options.scale, height: 180 * options.scale })),
      render,
      cleanup,
    });
    getDocumentMock.mockReturnValue({
      promise: Promise.resolve({ numPages: 1, getPage }),
      destroy,
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,cGFnZQ==');

    const file = new File(['fake pdf'], 'exam.pdf', { type: 'application/pdf' });
    Object.defineProperty(file, 'size', { value: Math.round(size * 1024 * 1024) });
    const images = await prepareLocalFiles([file]);

    expect(images).toEqual([{ mimeType: 'image/png', base64: 'cGFnZQ==', fileName: 'exam.pdf · page 1' }]);
    expect(getDocumentMock).toHaveBeenCalledOnce();
    expect(getPage).toHaveBeenCalledWith(1);
    expect(render).toHaveBeenCalledOnce();
    expect(HTMLCanvasElement.prototype.toDataURL).toHaveBeenCalledWith('image/png');
    expect(cleanup).toHaveBeenCalledOnce();
    expect(destroy).toHaveBeenCalledOnce();
  });


  it('renders vector PDF pages at up to 2200 pixels for legible scientific drawings', async () => {
    const destroy = vi.fn().mockResolvedValue(undefined);
    const getViewport = vi.fn((options: { scale: number }) => ({ width: 1000 * options.scale, height: 1600 * options.scale }));
    getDocumentMock.mockReturnValue({
      promise: Promise.resolve({
        numPages: 1,
        getPage: vi.fn().mockResolvedValue({ getViewport, render: vi.fn().mockReturnValue({ promise: Promise.resolve() }), cleanup: vi.fn() }),
      }),
      destroy,
    });
    const createCanvas = vi.spyOn(document, 'createElement');
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,aGlnaC1yZXM=');

    await prepareLocalFiles([new File(['pdf'], 'scientific-scheme.pdf', { type: 'application/pdf' })]);

    expect(getViewport).toHaveBeenLastCalledWith({ scale: 1.375 });
    const canvas = createCanvas.mock.results[0].value as HTMLCanvasElement;
    expect(canvas.width).toBe(1375);
    expect(canvas.height).toBe(2200);
    expect(HTMLCanvasElement.prototype.toDataURL).toHaveBeenCalledWith('image/png');
    expect(destroy).toHaveBeenCalledOnce();
  });

  it('rejects PDFs that exceed the twenty-page limit and cleans up the loading task', async () => {
    const destroy = vi.fn().mockResolvedValue(undefined);
    getDocumentMock.mockReturnValue({
      promise: Promise.resolve({ numPages: 21 }),
      destroy,
    });
    const file = new File(['fake pdf'], 'exam.pdf', { type: 'application/pdf' });
    await expect(prepareLocalFiles([file])).rejects.toThrow('contient 21 pages. La limite locale est de 20 pages');
    expect(destroy).toHaveBeenCalledOnce();
  });
});
