const P = process.env.PLANNER_ROOT!;
export default {
  root: P + '/wasmegg/ascension-planner',
  configFile: false,
  envDir: '/nonexistent',
  resolve: { alias: { '@planner': P + '/wasmegg/ascension-planner/src', '@': P + '/wasmegg/ascension-planner/src', lib: P + '/lib', ui: P + '/ui' } },
  ssr: { noExternal: true, target: 'node' },
  build: { ssr: true, outDir: process.env.SIM_OUT!, emptyOutDir: false, target: 'node22', minify: false, copyPublicDir: false,
    rollupOptions: { input: { kit: process.env.SIM_HOME! + '/kit/kit.ts' }, output: { entryFileNames: '[name].js' } } },
};
