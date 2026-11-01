import { COVER_MAX_SIZE, compressCoverImage, CoverImageError, dataUrlBytes, fitWithin } from './image';

describe('cover image sizing', () => {
  it('fits the longest side within 1600 px, keeping the aspect ratio', () => {
    expect(COVER_MAX_SIZE).toBe(1600);
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 6000)).toEqual({ width: 800, height: 1600 });
    expect(fitWithin(1920, 1080)).toEqual({ width: 1600, height: 900 });
  });

  it('never enlarges small images', () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(1600, 1600)).toEqual({ width: 1600, height: 1600 });
  });

  it('measures data URLs', () => {
    expect(dataUrlBytes('data:image/webp;base64,AAAA')).toBe(3);
    expect(dataUrlBytes('data:image/webp;base64,AAA=')).toBe(2);
  });

  it('refuses files that are not images before decoding them', async () => {
    const text = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    await expect(compressCoverImage(text)).rejects.toMatchObject({ reason: 'type' });
    await expect(compressCoverImage(text)).rejects.toBeInstanceOf(CoverImageError);
  });
});
