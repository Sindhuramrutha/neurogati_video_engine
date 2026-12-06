// The reader's interface (extraction.js, CommonJS, moved from the old app).
export interface Block {
  id: string
  kind: "heading" | "paragraph" | "list_item" | "table" | "figure"
  level: number
  text: string
  heading_path: string[]
  asset_path: string
  slide_number: number
}

/** Where pictures are stored: content-addressed, so a picture used on forty slides is stored once. */
export class AssetSink {
  constructor(directory: string, relativeTo: string)
}

export class SourceUnreadable extends Error {}

export function extractDocument(
  file: string,
  assets: AssetSink,
  options?: { keepTables?: boolean; keepFigures?: boolean },
): Promise<{ file_name: string; blocks: Block[]; extraction_note: string; source_bytes: number }>
