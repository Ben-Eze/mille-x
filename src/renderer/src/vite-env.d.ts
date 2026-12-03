/// <reference types="vite/client" />
declare module 'virtual:spec-map' {
  const map: Record<string, string[]>
  export default map
}
// pdf.js's compatibility build (polyfilled for Safari on iPad and iPhone, D1) has the same API but ships no types.
declare module 'pdfjs-dist/legacy/build/pdf.mjs' {
  export * from 'pdfjs-dist'
}
