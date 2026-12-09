/**
 * Every component a template uses must be imported (QA, 9 Dec 2026: HumilityOddsCard.vue drew <HumilityOddsBody> with no import,
 * so production rendered an unknown <humilityoddsbody> element and the open card had no table; Vue only warns in dev, and the card's
 * spec drew the body on its own, never through the card). This reads every .vue file under src: each PascalCase tag in its
 * <template> has to be imported (or declared) in its script, or be a Vue built-in.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = new URL('.', import.meta.url).pathname.replace(/components\/$/, '');
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap(n => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? (n === 'node_modules' ? [] : walk(p)) : p.endsWith('.vue') ? [p] : [];
  });
const BUILT_IN = new Set(['Transition', 'TransitionGroup', 'KeepAlive', 'Teleport', 'Suspense', 'Component', 'RouterLink', 'RouterView']);

function unresolved(file: string): string[] {
  const src = readFileSync(file, 'utf8');
  const tpl = /<template(?:\s[^>]*)?>([\s\S]*)<\/template>\s*(?=<script|<style|$)/.exec(src)?.[1] ?? '';
  const scripts = [...src.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]).join('\n');
  const used = new Set([...tpl.matchAll(/<([A-Z][A-Za-z0-9]*)[\s/>]/g)].map(m => m[1]));
  return [...used].filter(name => !BUILT_IN.has(name) && !new RegExp(`\\b${name}\\b`).test(scripts));
}

describe('component imports', () => {
  it('the guard sees a missing import (the HumilityOddsCard case)', () => {
    const fake = `<template><div><Missing :a="1" /></div></template>\n<script setup lang="ts">\nimport Other from './Other.vue';\n</script>`;
    const used = [...fake.matchAll(/<([A-Z][A-Za-z0-9]*)[\s/>]/g)].map(m => m[1]);
    expect(used).toContain('Missing');
    expect(/\bMissing\b/.test('import Other from "./Other.vue";')).toBe(false);
  });
  it('no .vue file under src uses a component it does not import', () => {
    const bad = walk(root).flatMap(f => unresolved(f).map(n => `${f.replace(root, '')}: <${n}>`));
    expect(bad).toEqual([]);
  });
});
