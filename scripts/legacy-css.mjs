// makes the built css work on older phone browsers (old chrome / android webview).
// tailwind v4 puts everything inside @layer and uses oklch colors, and browsers
// before chrome 99 just ignore all of that, so the page shows up with no styling.
// this runs after `vite build`: it lowers the colors etc with lightningcss and
// then unwraps the @layer blocks (they are already in the right order).
import { readFileSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { transform } from 'lightningcss';

const dir = 'dist/assets';
const targets = {
  chrome: 80 << 16,
  safari: 13 << 16,
  firefox: 78 << 16,
  samsung: 12 << 16,
};

function unwrapLayers(css) {
  let out = '';
  let i = 0;
  while (i < css.length) {
    if (css.startsWith('@layer', i)) {
      let j = i + 6;
      while (j < css.length && css[j] !== '{' && css[j] !== ';') j++;
      if (css[j] === ';') { i = j + 1; continue; } // "@layer a, b;" just drop it
      // find the matching closing brace and keep what is inside
      let depth = 1;
      let k = j + 1;
      while (k < css.length && depth > 0) {
        if (css[k] === '{') depth++;
        else if (css[k] === '}') depth--;
        k++;
      }
      out += unwrapLayers(css.slice(j + 1, k - 1));
      i = k;
      continue;
    }
    out += css[i];
    i++;
  }
  return out;
}

// :where() needs chrome 88. a simple one is just unwrapped (a bit more specific, fine here),
// a list like :where(a,b) becomes the old :-webkit-any(a,b)
function lowerWhere(css) {
  let out = '';
  let i = 0;
  while (i < css.length) {
    if (css.startsWith(':where(', i)) {
      let depth = 1;
      let k = i + 7;
      let topComma = false;
      while (k < css.length && depth > 0) {
        if (css[k] === '(') depth++;
        else if (css[k] === ')') depth--;
        else if (css[k] === ',' && depth === 1) topComma = true;
        k++;
      }
      const inner = lowerWhere(css.slice(i + 7, k - 1));
      out += topComma ? `:-webkit-any(${inner})` : inner;
      i = k;
      continue;
    }
    out += css[i];
    i++;
  }
  return out;
}

for (const f of readdirSync(dir).filter((x) => x.endsWith('.css') && !x.endsWith('-l.css'))) {
  const p = join(dir, f);
  const src = readFileSync(p, 'utf8');
  const lowered = transform({ filename: f, code: Buffer.from(src), minify: true, targets }).code.toString();
  // tailwind only sets its --tw-* starting values for browsers it thinks lack @property,
// old chrome lacks it too, so always set them
const flat = lowerWhere(unwrapLayers(lowered)).replace(/@supports \(\(\(-webkit-hyphens:none\)\) and[^{]*\{/, '@supports (display:block){');
  // new file name so a phone that cached the old css gets this one
  const name = f.replace(/\.css$/, '-l.css');
  writeFileSync(join(dir, name), flat);
  if (name !== f) unlinkSync(p);
  const html = readFileSync('dist/index.html', 'utf8');
  writeFileSync('dist/index.html', html.replace(`assets/${f}`, `assets/${name}`));
  const layersLeft = (flat.match(/@layer/g) || []).length;
  const oklchLeft = (flat.match(/oklch\(/g) || []).length;
  console.log(`${f}: ${src.length} -> ${flat.length} bytes, @layer left: ${layersLeft}, oklch left: ${oklchLeft}`);
}
