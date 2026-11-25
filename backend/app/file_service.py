"""文件服务层：目录遍历、复制移动、回收站、搜索索引。"""
from __future__ import annotations

import os
import shutil
import time
from pathlib import Path
from typing import Iterable, Iterator

from . import safe_paths as sp

# 回收站放在素材根目录内部（真实目录树），这样 Codex 也能直接看到
TRASH_DIRNAME = ".trash"

IMAGE_EXT = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg", ".ico", ".tif", ".tiff", ".avif"}
AUDIO_EXT = {".mp3", ".wav", ".ogg", ".m4a", ".flac", ".aac", ".wma", ".opus"}
VIDEO_EXT = {".mp4", ".webm", ".mov", ".avi", ".mkv", ".m4v", ".flv", ".wmv", ".mpg", ".mpeg"}
DOCUMENT_EXT = {
    ".md", ".markdown", ".txt", ".pdf", ".doc", ".docx", ".xls", ".xlsx",
    ".ppt", ".pptx", ".csv", ".json", ".yaml", ".yml", ".xml", ".html", ".htm", ".rtf",
}
ARCHIVE_EXT = {".zip", ".rar", ".7z", ".tar", ".gz", ".bz2", ".xz"}

# 可在浏览器内直接预览的类型
BROWSER_PREVIEW = IMAGE_EXT | AUDIO_EXT | VIDEO_EXT | {".pdf", ".md", ".markdown", ".txt", ".csv", ".json", ".html"}


def classify(path: Path) -> str:
    ext = path.suffix.lower()
    if ext in IMAGE_EXT:
        return "image"
    if ext in AUDIO_EXT:
        return "audio"
    if ext in VIDEO_EXT:
        return "video"
    if ext in DOCUMENT_EXT:
        return "document"
    if ext in ARCHIVE_EXT:
        return "archive"
    return "other"


def is_previewable(path: Path) -> bool:
    if path.is_dir():
        return False
    ext = path.suffix.lower()
    if ext in BROWSER_PREVIEW:
        return True
    # Office 文档走服务端转换预览
    return ext in {".docx", ".xlsx", ".pptx"}


def _dir_size(path: Path) -> int:
    if path.is_file():
        return path.stat().st_size
    total = 0
    for root, _dirs, files in os.walk(path):
        for f in files:
            try:
                total += (Path(root) / f).stat().st_size
            except OSError:
                pass
    return total


def _trash_root() -> Path:
    tr = sp.ROOT / TRASH_DIRNAME
    tr.mkdir(parents=True, exist_ok=True)
    return tr


def _is_trash(rel: str) -> bool:
    return rel == TRASH_DIRNAME or rel.startswith(TRASH_DIRNAME + "/")


def file_info(abs_path: Path, rel_path: str) -> dict:
    st = abs_path.stat()
    is_dir = abs_path.is_dir()
    return {
        "name": abs_path.name,
        "path": rel_path,
        "kind": "other" if is_dir else classify(abs_path),
        "is_dir": is_dir,
        "size": 0 if is_dir else st.st_size,
        "ext": abs_path.suffix.lower(),
        "modified": st.st_mtime,
        "created": st.st_ctime,
        "child_count": len(list(abs_path.iterdir())) if is_dir else None,
        "previewable": is_previewable(abs_path),
    }


def list_dir(rel: str) -> dict:
    """列出目录内容，隐藏回收站目录本身。"""
    target = sp.resolve_within(rel)
    if not target.exists():
        raise FileNotFoundError(f"目录不存在: {rel}")
    if not target.is_dir():
        raise NotADirectoryError(f"不是目录: {rel}")

    folders, files = [], []
    for entry in sorted(target.iterdir(), key=lambda p: p.name.lower()):
        if entry.name == TRASH_DIRNAME:
            continue
        entry_rel = sp.to_rel_path(entry)
        try:
            info = file_info(entry, entry_rel)
        except OSError:
            continue
        if entry.is_dir():
            folders.append(info)
        else:
            files.append(info)

    parent = None
    if rel:
        parent_rel = sp.normalize_rel_path(rel)
        parent = str(Path(parent_rel).parent.as_posix())
        if parent == ".":
            parent = ""

    return {"path": sp.normalize_rel_path(rel), "parent": parent, "folders": folders, "files": files}


def mkdir(rel_parent: str, name: str) -> dict:
    safe_name = sp.sanitize_name(name)
    parent = sp.resolve_within(rel_parent)
    parent.mkdir(parents=True, exist_ok=True)
    target = parent / safe_name
    if target.exists():
        raise FileExistsError(f"已存在同名项目: {safe_name}")
    target.mkdir()
    return file_info(target, sp.to_rel_path(target))


def rename(rel_path: str, new_name: str) -> dict:
    source = sp.resolve_within(rel_path)
    if not source.exists():
        raise FileNotFoundError(f"项目不存在: {rel_path}")
    safe_name = sp.sanitize_name(new_name)
    target = source.parent / safe_name
    if target.exists() and target != source:
        raise FileExistsError(f"已存在同名项目: {safe_name}")
    source.rename(target)
    return file_info(target, sp.to_rel_path(target))


def _unique_in_dir(dest_dir: Path, name: str) -> Path:
    """在目标目录内生成不冲突的名称（不覆盖已有文件）。"""
    candidate = dest_dir / name
    if not candidate.exists():
        return candidate
    stem = Path(name).stem
    suffix = Path(name).suffix
    for i in range(1, 1000):
        c = dest_dir / f"{stem}-{i}{suffix}"
        if not c.exists():
            return c
    raise FileExistsError("无法生成唯一文件名")


def _would_nest(source: Path, dest_dir: Path) -> bool:
    """判断把 source 放进 dest_dir 是否会造成目录嵌套自身。

    需要拦截两种情况：
    - dest_dir 就是 source 本身
    - dest_dir 位于 source 内部（source 是 dest_dir 的祖先）
    """
    src = source.resolve()
    dest = dest_dir.resolve()
    return dest == src or src in dest.parents


def move_many(paths: Iterable[str], dest: str) -> list[dict]:
    dest_dir = sp.resolve_within(dest)
    dest_dir.mkdir(parents=True, exist_ok=True)
    results = []
    for rel in paths:
        source = sp.resolve_within(rel)
        if not source.exists():
            raise FileNotFoundError(f"项目不存在: {rel}")
        if _would_nest(source, dest_dir):
            raise ValueError("不能把项目移动到自身或其子目录中")
        if source.parent == dest_dir:
            results.append(file_info(source, sp.to_rel_path(source)))
            continue
        target = _unique_in_dir(dest_dir, source.name)
        shutil.move(str(source), str(target))
        results.append(file_info(target, sp.to_rel_path(target)))
    return results


def copy_many(paths: Iterable[str], dest: str) -> list[dict]:
    dest_dir = sp.resolve_within(dest)
    dest_dir.mkdir(parents=True, exist_ok=True)
    results = []
    for rel in paths:
        source = sp.resolve_within(rel)
        if not source.exists():
            raise FileNotFoundError(f"项目不存在: {rel}")
        if _would_nest(source, dest_dir):
            raise ValueError("不能把项目复制到自身或其子目录中")
        target = _unique_in_dir(dest_dir, source.name)
        if source.is_dir():
            shutil.copytree(source, target)
        else:
            shutil.copy2(source, target)
        results.append(file_info(target, sp.to_rel_path(target)))
    return results


def _trash_target_name(rel_path: str) -> str:
    """放入回收站时生成条目名，保留原始相对路径以便原位恢复。

    名称格式：<时间戳>_<原相对路径中的 / 替换为 __>，例如
    `20261119-153830_游戏素材__图片__货物_烤串_01.png`。
    """
    stamp = time.strftime("%Y%m%d-%H%M%S")
    flattened = rel_path.replace("/", "__")
    return f"{stamp}_{flattened}"


def _decode_trash_name(stored_name: str) -> tuple[str, str]:
    """从回收站条目名还原 (原相对路径, 文件名)。"""
    if "_" not in stored_name:
        return stored_name, stored_name
    _, _, flattened = stored_name.partition("_")
    rel = flattened.replace("__", "/")
    return rel, rel.rsplit("/", 1)[-1]


def move_to_trash(paths: Iterable[str]) -> list[dict]:
    tr = _trash_root()
    results = []
    for rel in paths:
        source = sp.resolve_within(rel)
        if not source.exists():
            raise FileNotFoundError(f"项目不存在: {rel}")
        if source == sp.ROOT.resolve() or sp.ROOT.resolve() not in source.parents:
            raise ValueError("不能把素材根目录放入回收站")
        rel_norm = sp.normalize_rel_path(rel)
        target = _unique_in_dir(tr, _trash_target_name(rel_norm))
        shutil.move(str(source), str(target))
        st = target.stat()
        results.append({
            "original_path": rel_norm,
            "trash_path": sp.to_rel_path(target),
            "name": source.name,
            "is_dir": target.is_dir(),
            "size": 0 if target.is_dir() else st.st_size,
            "deleted_at": time.time(),
        })
    return results


def list_trash() -> list[dict]:
    tr = _trash_root()
    items = []
    for entry in sorted(tr.iterdir(), key=lambda p: p.name):
        st = entry.stat()
        original_rel, name = _decode_trash_name(entry.name)
        items.append({
            "original_path": original_rel,
            "trash_path": sp.to_rel_path(entry),
            "name": name,
            "is_dir": entry.is_dir(),
            "size": 0 if entry.is_dir() else st.st_size,
            "deleted_at": st.st_mtime,
        })
    return items


def restore_from_trash(trash_path: str) -> dict:
    """把回收站中的项目恢复到它原来的目录与名称。"""
    source = sp.resolve_within(trash_path)
    if not source.exists():
        raise FileNotFoundError(f"回收站项目不存在: {trash_path}")

    original_rel, original_name = _decode_trash_name(source.name)
    target = sp.resolve_within(original_rel)
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists():
        target = _unique_in_dir(target.parent, original_name)
    shutil.move(str(source), str(target))
    return file_info(target, sp.to_rel_path(target))


def purge_trash(trash_path: str | None = None) -> dict:
    tr = _trash_root()
    if trash_path:
        target = sp.resolve_within(trash_path)
        sp.safe_delete(target)
        return {"deleted": 1}
    count = 0
    for entry in list(tr.iterdir()):
        sp.safe_delete(entry)
        count += 1
    return {"deleted": count}


def delete_permanently(paths: Iterable[str]) -> int:
    count = 0
    for rel in paths:
        target = sp.resolve_within(rel)
        if not target.exists():
            continue
        sp.safe_delete(target)
        count += 1
    return count


def iter_all_files() -> Iterator[tuple[Path, str]]:
    """遍历素材根目录下所有文件（跳过回收站）。"""
    root = sp.ROOT.resolve()
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d != TRASH_DIRNAME]
        for name in filenames:
            abs_path = Path(dirpath) / name
            try:
                rel = abs_path.resolve().relative_to(root).as_posix()
            except ValueError:
                continue
            yield abs_path, rel


def folder_size(rel: str) -> int:
    target = sp.resolve_within(rel)
    return _dir_size(target)
