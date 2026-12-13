// Bundles a Node entry point (ESM, workspaces) into ONE CommonJS file for a Node single executable
// application (SEA). Only built-in modules (node:*) may stay external: a SEA cannot load packages.
//
//   node packaging/windows/bundle.mjs <entry.js> <out.cjs> <version>
import { build } from 'esbuild';
import { builtinModules } from 'node:module';

const [entry, outfile, version = '0.0.0'] = process.argv.slice(2);
if (!entry || !outfile) {
  console.error('usage: node bundle.mjs <entry.js> <out.cjs> <version>');
  process.exit(4);
}
const result = await build({
  entryPoints: [entry],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  minify: false, // readable stack traces in the office PC's log
  legalComments: 'inline',
  external: [...builtinModules, ...builtinModules.map((m) => `node:${m}`), 'node:sqlite'],
  define: {
    __SAHAKARI_VERSION__: JSON.stringify(version),
    __SAHAKARI_BUNDLE__: 'true',
  },
  logLevel: 'warning',
  // import.meta is only used in guarded "run as CLI" checks, which are skipped in the bundle
  logOverride: { 'empty-import-meta': 'silent' },
  metafile: true,
});
const inputs = Object.keys(result.metafile.inputs);
const bad = inputs.filter((f) => f.includes('node_modules') && !/node_modules[\/]@sahakari[\/]/.test(f));
console.log(`[bundle] ${entry} -> ${outfile} (${inputs.length} files${bad.length ? `, ${bad.length} from npm` : ''})`);
