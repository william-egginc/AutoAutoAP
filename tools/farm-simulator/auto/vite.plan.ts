const P = process.env.PLANNER_ROOT!, APP = P + '/wasmegg/ascension-planner', HOME = process.env.SIM_HOME!;
export default {
  root: APP, configFile: false, envDir: '/nonexistent',
  // This folder has no packages of its own: anything auto/ imports by name is found as the planner's own source would find it.
  plugins: [{ name: 'as-the-planner', enforce: 'pre' as const, async resolveId(this: any, id: string, from?: string) { if (from?.startsWith(HOME + '/auto/') && (id === 'vue' || id === 'pinia')) return this.resolve(id, APP + '/src/main.ts', { skipSelf: true }); return null; } }],
  resolve: { alias: { '@planner': APP + '/src', '@': APP + '/src', lib: P + '/lib', ui: P + '/ui' } },
  ssr: { noExternal: true, target: 'node' },
  build: { ssr: true, outDir: process.env.SIM_OUT!, emptyOutDir: false, target: 'node22', minify: false, copyPublicDir: false, rollupOptions: { input: { plan: HOME + '/auto/plan.ts' }, output: { entryFileNames: '[name].js', inlineDynamicImports: true } } },
};
