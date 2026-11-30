import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dedupeReferenceImages,
  isSafeReferenceImageUrl,
  normalizeGoogleCseItems,
  normalizeWikimediaPages,
  stripHtmlTags,
} from './services/referenceImageService';

test('stripHtmlTags strips markup and decodes basic entities cleanly', () => {
  assert.equal(
    stripHtmlTags('<p>Diagram of the <b>Human Heart</b> &amp; valves</p>'),
    'Diagram of the Human Heart & valves'
  );
});

test('isSafeReferenceImageUrl enforces https, approved hosts, and blocks SSRF private ranges', () => {
  assert.equal(
    isSafeReferenceImageUrl('https://upload.wikimedia.org/wikipedia/commons/a/a1/Heart.svg'),
    true
  );
  assert.equal(
    isSafeReferenceImageUrl(
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a1/Heart.svg/960px-Heart.svg.png'
    ),
    true
  );
  assert.equal(
    isSafeReferenceImageUrl('https://images.unsplash.com/photo-12345'),
    true
  );
  assert.equal(
    isSafeReferenceImageUrl('https://cdn.britannica.com/heart.png', true),
    true
  );
  assert.equal(
    isSafeReferenceImageUrl('https://127.0.0.1/secret.png', true),
    false
  );
  assert.equal(
    isSafeReferenceImageUrl('https://localhost:3000/img.png', true),
    false
  );
  assert.equal(
    isSafeReferenceImageUrl('https://10.0.0.1/img.png', true),
    false
  );
  assert.equal(
    isSafeReferenceImageUrl('https://192.168.1.50/img.png', true),
    false
  );
  assert.equal(
    isSafeReferenceImageUrl('http://upload.wikimedia.org/wikipedia/commons/a/a1/Heart.svg'),
    false
  );
  assert.equal(
    isSafeReferenceImageUrl('https://169.254.169.254/latest/meta-data'),
    false
  );
  assert.equal(
    isSafeReferenceImageUrl('javascript:alert(1)'),
    false
  );
});

test('normalizeWikimediaPages filters allowed MIME types, sanitizes metadata, ranks English diagrams first, and skips unsafe or tiny URLs', () => {
  const normalized = normalizeWikimediaPages(
    {
      '100': {
        pageid: 100,
        title: 'File:Photosynthesis_tr.svg',
        imageinfo: [
          {
            url: 'https://upload.wikimedia.org/wikipedia/commons/0/01/Photosynthesis_tr.svg',
            thumburl:
              'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/01/Photosynthesis_tr.svg/960px-Photosynthesis_tr.svg.png',
            descriptionurl: 'https://commons.wikimedia.org/wiki/File:Photosynthesis_tr.svg',
            mime: 'image/svg+xml',
            width: 1000,
            height: 800,
          },
        ],
      },
      '101': {
        pageid: 101,
        title: 'File:Human_Heart_Diagram_en.svg',
        imageinfo: [
          {
            url: 'https://upload.wikimedia.org/wikipedia/commons/1/12/Human_Heart_Diagram_en.svg',
            thumburl:
              'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/12/Human_Heart_Diagram_en.svg/960px.png',
            descriptionurl: 'https://commons.wikimedia.org/wiki/File:Human_Heart_Diagram_en.svg',
            mime: 'image/svg+xml',
            width: 1200,
            height: 900,
            extmetadata: {
              ObjectName: { value: '<span>Human Heart Anatomy</span>' },
              ImageDescription: { value: '<p>Labeled chambers and valves.</p>' },
              Artist: { value: '<a href="https://example.com">Medical Illustrator</a>' },
              LicenseShortName: { value: 'CC BY-SA 4.0' },
            },
          },
        ],
      },
      '102': {
        pageid: 102,
        title: 'File:Lecture_Slides.pdf',
        imageinfo: [
          {
            url: 'https://upload.wikimedia.org/wikipedia/commons/a/ab/Lecture_Slides.pdf',
            mime: 'application/pdf',
          },
        ],
      },
      '103': {
        pageid: 103,
        title: 'File:Unsafe_Host.png',
        imageinfo: [
          {
            url: 'https://evil.example.org/image.png',
            mime: 'image/png',
            width: 500,
            height: 400,
          },
        ],
      },
      '104': {
        pageid: 104,
        title: 'File:Tiny_Icon.png',
        imageinfo: [
          {
            url: 'https://upload.wikimedia.org/wikipedia/commons/1/13/Tiny_Icon.png',
            mime: 'image/png',
            width: 32,
            height: 32,
          },
        ],
      },
    },
    'human heart diagram'
  );

  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].title, 'Human Heart Anatomy');
  assert.equal(normalized[0].caption, 'Labeled chambers and valves.');
  assert.equal(normalized[0].attribution, 'Medical Illustrator · CC BY-SA 4.0');
  assert.equal(normalized[0].sourceName, 'Wikimedia Commons');
});

test('normalizeGoogleCseItems sanitizes external web image results and blocks unsafe URLs', () => {
  const items = normalizeGoogleCseItems([
    {
      title: '<b>Photosynthesis Diagram</b>',
      link: 'https://cdn.example.edu/photosynthesis.png',
      snippet: 'Light reactions &amp; Calvin cycle',
      displayLink: 'example.edu',
      mime: 'image/png',
      image: {
        contextLink: 'https://example.edu/biology/photosynthesis',
        thumbnailLink: 'https://encrypted-tbn0.gstatic.com/images?q=abc',
        width: 800,
        height: 600,
      },
    },
    {
      title: 'SSRF Blocked',
      link: 'https://192.168.0.10/internal.png',
      mime: 'image/png',
      image: { width: 800, height: 600 },
    },
  ]);

  assert.equal(items.length, 1);
  assert.equal(items[0].title, 'Photosynthesis Diagram');
  assert.equal(items[0].caption, 'Light reactions & Calvin cycle');
  assert.equal(items[0].sourceName, 'example.edu');
});

test('dedupeReferenceImages removes duplicate URLs and titles', () => {
  const deduped = dedupeReferenceImages([
    {
      id: '1',
      url: 'https://upload.wikimedia.org/a.png',
      thumbnailUrl: 'https://thumb.wikimedia.org/a_thumb.png',
      title: 'OSI Model',
      caption: 'OSI Model',
      sourceName: 'Wikimedia Commons',
      sourceUrl: 'https://commons.wikimedia.org',
      attribution: 'Wikimedia Contributor · CC BY-SA 4.0',
    },
    {
      id: '2',
      url: 'https://upload.wikimedia.org/a.png',
      thumbnailUrl: 'https://thumb.wikimedia.org/a_thumb.png',
      title: 'OSI Model Duplicate',
      caption: 'Dup',
      sourceName: 'Wikimedia Commons',
      sourceUrl: 'https://commons.wikimedia.org',
      attribution: 'Wikimedia Contributor · CC BY-SA 4.0',
    },
  ]);
  assert.equal(deduped.length, 1);
});
