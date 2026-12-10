import test from 'node:test';
import assert from 'node:assert/strict';
import { responsiveImageStems } from '../../site/scripts/responsive-image-stems.mjs';

test('different formats with the same image stem cannot overwrite generated variants', () => {
 const stems=responsiveImageStems(['detail-01.jpg', 'detail-01.png', 'front-public.jpg']);
 assert.deepEqual([...stems], [['detail-01.jpg','detail-01--jpg'],['detail-01.png','detail-01--png'],['front-public.jpg','front-public']]);
});

test('case and Unicode variants, existing suffixes and input order do not create output collisions', () => {
 const names=['ä.jpg','a\u0308.PNG','Ä.png','ä--png.webp','a\u0308--jpg-2.jpg','detail.jpg'];
 const a=responsiveImageStems(names), b=responsiveImageStems(names.reverse());
 assert.deepEqual(a,b);
 assert.equal(new Set([...a.values()].map(x=>x.normalize('NFC').toLowerCase())).size,a.size);
 assert.equal(a.get('ä--png.webp'),'ä--png');
});
