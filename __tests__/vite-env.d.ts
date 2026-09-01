import type { ImportGlobFunction } from 'vite';

declare global {
  interface ImportMeta {
    glob: ImportGlobFunction;
  }
}

export {};
