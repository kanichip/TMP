import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');
// These engine modules use single-line named imports and named declarations.
const modules = ['player', 'formats', 'allocator', 'initializer', 'evaluator', 'validator', 'optimizer'];
const engine = (await Promise.all(modules.map(async name => {
  const source = await read('src/' + name + '.js');
  return source.replace(/^import \{[^\n]+\} from '\.\/[^'\n]+';\r?$/gm, '')
    .replace(/^export (?=(?:const|function|class) )/gm, '');
}))).join('\n');
const worker = engine + '\n' + await read('web/worker.js');
const app = await read('web/main.js');
const settings = await read('setting.json').catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return null;
});
if (settings !== null) JSON.parse(settings);
const html = (await read('web/index.html')).replace('<!-- SCRIPT -->', () =>
  '<script>\nconst workerSource = ' + JSON.stringify(worker).replaceAll('<', '\\u003c') +
  ';\nconst bundledSettings = ' + JSON.stringify(settings).replaceAll('<', '\\u003c') +
  ';\n' + app.replace(/<\/script/gi, '<\\/script') + '\n</script>');
const output = process.argv[2] ?? fileURLToPath(new URL('../dist/', import.meta.url));
await mkdir(output, { recursive: true });
await writeFile(join(output, 'index.html'), html);

if (settings !== null) await writeFile(join(output, 'setting.json'), settings);
