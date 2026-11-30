import test from 'node:test';
import assert from 'node:assert/strict';
import { isSafeWallpaperUrl, shouldRenderCustomWallpaper } from './wallpaper';

test('isSafeWallpaperUrl accepts valid https, blob, and image data URLs while rejecting unsafe URIs', () => {
  assert.equal(isSafeWallpaperUrl('https://cdn.example.com/wall.jpg'), true);
  assert.equal(isSafeWallpaperUrl('blob:http://localhost:3000/abc-123'), true);
  assert.equal(isSafeWallpaperUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeWallpaperUrl('/assets/aistudio/demo.png'), true);
  assert.equal(isSafeWallpaperUrl('javascript:alert(1)'), false);
  assert.equal(isSafeWallpaperUrl('data:text/html;base64,PGgxPkZha2U8L2gxPg=='), false);
  assert.equal(isSafeWallpaperUrl(''), false);
  assert.equal(isSafeWallpaperUrl(undefined), false);
});

test('shouldRenderCustomWallpaper enables custom layer only when preset is custom and URL is safe', () => {
  assert.equal(
    shouldRenderCustomWallpaper('custom', 'https://example.supabase.co/storage/v1/object/sign/wall.png'),
    true
  );
  assert.equal(shouldRenderCustomWallpaper('rain', 'https://example.com/wall.png'), false);
  assert.equal(shouldRenderCustomWallpaper('custom', ''), false);
  assert.equal(shouldRenderCustomWallpaper('custom', 'javascript:alert(1)'), false);
});
