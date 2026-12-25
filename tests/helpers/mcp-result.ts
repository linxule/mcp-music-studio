// Type-safe narrowing helpers for MCP CallToolResult content blocks and
// ReadResourceResult items in tests.

export function blockText(block: { type: string } | undefined): string {
  if (!block || block.type !== "text" || !("text" in block) || typeof block.text !== "string") {
    throw new Error(`Expected a text content block, got ${block?.type ?? "undefined"}`);
  }
  return block.text;
}

export function textOf(
  result: { content: ReadonlyArray<{ type: string }> },
  index = 0,
): string {
  return blockText(result.content[index]);
}

export function resourceText(
  item: { uri: string; text?: string } | { uri: string; blob: string } | undefined,
): string {
  if (!item || !("text" in item) || typeof item.text !== "string") {
    throw new Error(`Expected text resource contents for ${item?.uri ?? "undefined"}`);
  }
  return item.text;
}
