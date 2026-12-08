// =============================================================================
// safeJsonForScript — JSON literal safe to inline inside a <script> element
//
// JSON.stringify doesn't escape <, > or &. Inlined into a <script> block, a
// payload containing `</script><script>alert(1)` would break out of the block.
// Unicode-escaping those three characters keeps the literal inert while parsing
// to exactly the same value.
//
// Dependency-free so both the Node browser-fallback generators and any future
// worker-side HTML emitter can share it.
// =============================================================================

export function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** FNV-1a 32-bit digest as 8 lowercase hex digits. */
export function fnv1a32(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}
