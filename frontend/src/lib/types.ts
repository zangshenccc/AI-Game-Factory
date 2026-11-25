/** 与后端 API 对应的类型定义。 */

export type Kind = 'image' | 'audio' | 'video' | 'document' | 'archive' | 'other';

export interface FileInfo {
  name: string;
  path: string;
  kind: Kind;
  is_dir: boolean;
  size: number;
  ext: string;
  modified: number;
  created: number;
  child_count: number | null;
  previewable: boolean;
}

export interface ListResponse {
  path: string;
  parent: string | null;
  folders: FileInfo[];
  files: FileInfo[];
}

export interface TreeNode {
  name: string;
  path: string;
  parent: string | null;
}

export interface SearchHit {
  name: string;
  path: string;
  kind: Kind;
  is_dir: boolean;
  size: number;
  modified: number;
  match_type: 'name' | 'content';
  snippet: string | null;
}

export interface SearchResponse {
  query: string;
  hits: SearchHit[];
  total: number;
  truncated: boolean;
}

export interface TrashItem {
  original_path: string;
  trash_path: string;
  name: string;
  is_dir: boolean;
  size: number;
  deleted_at: number;
}

/* ---- 预览返回结构 ---- */

export interface MarkdownPreview {
  type: 'markdown';
  raw: string;
  html: string;
}

export interface TextPreview {
  type: 'text';
  raw: string;
}

export interface PdfPreview {
  type: 'pdf';
  pages: { number: number; text: string }[];
  page_count: number;
  error?: string;
}

export interface DocxPreview {
  type: 'docx';
  paragraphs: { text: string; style: string }[];
  tables: string[][][];
  error?: string;
}

export interface XlsxPreview {
  type: 'xlsx';
  sheets: { name: string; rows: string[][]; max_row: number; max_column: number }[];
  error?: string;
}

export interface PptxPreview {
  type: 'pptx';
  slides: { number: number; texts: string[] }[];
  error?: string;
}

export type PreviewData =
  | MarkdownPreview
  | TextPreview
  | PdfPreview
  | DocxPreview
  | XlsxPreview
  | PptxPreview;
