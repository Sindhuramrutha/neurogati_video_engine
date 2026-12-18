export interface Block {
  id: string
  kind: "heading" | "paragraph" | "list_item" | "table" | "figure"
  level: number
  text: string
  heading_path: string[]
  asset_path: string
  slide_number: number
}

export class AssetSink {
  constructor(directory: string, relativeTo: string)
}

export class SourceUnreadable extends Error {}

export function extractDocument(
  file: string,
  assets: AssetSink,
  options?: { keepTables?: boolean; keepFigures?: boolean },
): Promise<{ file_name: string; blocks: Block[]; extraction_note: string; source_bytes: number }>
