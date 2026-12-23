import { describe, it, expect } from 'vitest';
import { detectImageType, isAllowedImageType, cleanFileName } from './image-type';

describe('detectImageType', () => {
  it('recognises PNG, JPEG, GIF and WebP by their bytes', () => {
    expect(detectImageType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]))).toBe('image/png');
    expect(detectImageType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(detectImageType(Buffer.from('GIF89a....'))).toBe('image/gif');
    expect(detectImageType(Buffer.from('GIF87a....'))).toBe('image/gif');
    expect(detectImageType(Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBPVP8 ')]))).toBe('image/webp');
  });

  it('refuses SVG, HTML, empty and truncated input', () => {
    for (const text of ['<svg xmlns="http://www.w3.org/2000/svg"/>', '<!doctype html><script>', '', 'RIFF1234WAVE', 'GIF8']) {
      expect(detectImageType(Buffer.from(text)), text).toBeNull();
    }
    expect(detectImageType(Buffer.from([0x89, 0x50, 0x4e]))).toBeNull();
  });
});

describe('isAllowedImageType and cleanFileName', () => {
  it('allows only the four raster types', () => {
    expect(isAllowedImageType('image/png')).toBe(true);
    expect(isAllowedImageType('image/svg+xml')).toBe(false);
    expect(isAllowedImageType(undefined)).toBe(false);
  });

  it('keeps the last path segment, without quotes or control characters', () => {
    expect(cleanFileName('C:\\Users\\x\\shot.png')).toBe('shot.png');
    expect(cleanFileName('../../a"b\u0000.png')).toBe('ab.png');
    expect(cleanFileName('///')).toBe('image');
    expect(cleanFileName('x'.repeat(300)).length).toBe(200);
  });
});
