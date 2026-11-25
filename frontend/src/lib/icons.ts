/**
 * 统一图标层。
 *
 * 规则（来自 unslop 规范）：
 * - 一套线性图标，统一 18px，stroke 1.5
 * - 图标颜色跟随文字角色，不给图标单独上色
 * - 素材类型不用 emoji 表达，改用「图标 + 左侧极细色条」
 */
import {
  FileText,
  FileAudio,
  FileVideo,
  FileImage,
  FileArchive,
  File as FileIcon,
  Folder,
  type LucideIcon,
} from 'lucide-react';
import type { Kind } from './types';

export const ICON_SIZE = 18;
export const ICON_STROKE = 1.5;

/** 每种素材类型对应一个图标，图标本身不带颜色 */
export const KIND_ICON_MAP: Record<Kind, LucideIcon> = {
  image: FileImage,
  audio: FileAudio,
  video: FileVideo,
  document: FileText,
  archive: FileArchive,
  other: FileIcon,
};

/** 目录树与网格里的文件夹图标 */
export const FolderIcon = Folder;

/**
 * 类型色条的颜色。饱和度压得很低，只是一条 2px 的色带，
 * 用于在网格里快速分辨类型，不承担装饰作用。
 */
export const KIND_BAR: Record<Kind, string> = {
  image: 'var(--kind-image)',
  audio: 'var(--kind-audio)',
  video: 'var(--kind-video)',
  document: 'var(--kind-document)',
  archive: 'var(--kind-archive)',
  other: 'var(--kind-other)',
};
