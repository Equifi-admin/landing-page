// Turns portal/ into the three files that visitors load from investors/.
// Run "npm run build" after changing anything in portal/, and commit the result.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

/** Returns { file name: contents } without writing anything. */
export async function buildPortal() {
  const result = await build({
    entryPoints: [here('app.js'), here('styles.css')],
    bundle: true,
    minify: true,
    format: 'esm',
    target: ['es2022', 'safari16'],
    legalComments: 'eof',
    outdir: here('../investors'),
    // Live updates (websockets) aren't used, and are a quarter of the Supabase library.
    alias: { '@supabase/realtime-js': here('no-realtime.js') },
    write: false,
  });
  const files = Object.fromEntries(result.outputFiles.map((file) => [file.path.split(/[\\/]/).pop(), file.text]));

  let page = await readFile(here('index.html'), 'utf8');
  // The version in each address changes with the contents, so browsers never mix old and new files.
  for (const [name, text] of Object.entries(files)) {
    const version = createHash('sha256').update(text).digest('hex').slice(0, 10);
    page = page.replace(`"${name}"`, `"${name}?v=${version}"`);
  }
  // Lets the one inline script run under the Content Security Policy.
  const inline = page.match(/<script>([^]*?)<\/script>/)[1];
  page = page.replace('INLINE_HASH', `sha256-${createHash('sha256').update(inline).digest('base64')}`);
  return { ...files, 'index.html': page };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await mkdir(here('../investors'), { recursive: true });
  for (const [name, text] of Object.entries(await buildPortal())) {
    await writeFile(here(`../investors/${name}`), text);
    console.log(`investors/${name}  ${(text.length / 1024).toFixed(0)} KB`);
  }
}
