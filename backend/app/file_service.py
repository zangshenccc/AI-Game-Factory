"""文件服务层：目录遍历、复制移动、回收站、搜索索引。"""
from __future__ import annotations

import json
import os
import shutil
import time
from pathlib import Path
from tempfile import mkdtemp
from threading import Lock
from typing import Iterable, Iterator

from . import safe_paths as sp

# 回收站放在素材根目录内部（真实目录树），这样 Codex 也能直接看到
TRASH_DIRNAME = ".trash"
MUTATION_LOCK = Lock()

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
    tr = sp.ROOT.resolve() / TRASH_DIRNAME
    if tr.is_symlink():
        raise sp.PathSecurityError("回收站不能是符号链接")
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
    if not os.path.lexists(candidate):
        return candidate
    stem = Path(name).stem
    suffix = Path(name).suffix
    for i in range(1, 1000):
        c = dest_dir / f"{stem}-{i}{suffix}"
        if not os.path.lexists(c):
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
    sources = [sp.resolve_within(rel) for rel in paths]
    if len(set(sources)) != len(sources):
        raise ValueError("批量移动包含重复项目")
    selected = set(sources)
    for source in sources:
        if not source.exists():
            raise FileNotFoundError(f"项目不存在: {sp.to_rel_path(source)}")
        if _would_nest(source, dest_dir):
            raise ValueError("不能把项目移动到自身或其子目录中")
        if selected.intersection(source.parents):
            raise ValueError("不能同时移动文件夹和其中的项目")

    dest_dir.mkdir(parents=True, exist_ok=True)
    results = []
    moved = []
    try:
        for source in sources:
            target = source
            if source.parent != dest_dir:
                target = _unique_in_dir(dest_dir, source.name)
                shutil.move(str(source), str(target))
                moved.append((source, target))
            results.append(file_info(target, sp.to_rel_path(target)))
    except Exception:
        for source, target in reversed(moved):
            if os.path.lexists(source):
                raise FileExistsError(f"移动中断，无法安全恢复已移动项目: {sp.to_rel_path(target)}")
            shutil.move(str(target), str(source))
        raise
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


def _decode_trash_name(stored_name: str) -> tuple[str, str]:
    """从回收站条目名还原 (原相对路径, 文件名)。"""
    if "_" not in stored_name:
        return stored_name, stored_name
    _, _, flattened = stored_name.partition("_")
    rel = flattened.replace("__", "/")
    return rel, rel.rsplit("/", 1)[-1]


def _trash_entry(trash_path: str) -> Path:
    rel = sp.normalize_rel_path(trash_path)
    parts = rel.split("/")
    if len(parts) != 2 or parts[0] != TRASH_DIRNAME:
        raise sp.PathSecurityError("只能操作回收站中的直接条目")
    entry = _trash_root() / parts[1]
    if entry.is_symlink():
        raise sp.PathSecurityError("不能操作回收站中的符号链接")
    if not entry.exists():
        raise FileNotFoundError(f"回收站项目不存在: {rel}")
    return entry


def _trash_details(entry: Path) -> tuple[Path, str, float]:
    if entry.name.startswith("entry-") and entry.is_dir():
        metadata = json.loads((entry / "metadata.json").read_text(encoding="utf-8"))
        payload = entry / "payload"
        if payload.is_symlink():
            raise sp.PathSecurityError("回收站内容不能是符号链接")
        return payload, metadata["original_path"], metadata["deleted_at"]
    # 旧条目用扁平文件名存储，保留原来的解码方式。
    original_rel, _ = _decode_trash_name(entry.name)
    return entry, original_rel, entry.stat().st_mtime


def _trash_info(entry: Path) -> dict:
    payload, original_rel, deleted_at = _trash_details(entry)
    st = payload.stat()
    return {
        "original_path": original_rel,
        "trash_path": sp.to_rel_path(entry),
        "name": original_rel.rsplit("/", 1)[-1],
        "is_dir": payload.is_dir(),
        "size": 0 if payload.is_dir() else st.st_size,
        "deleted_at": deleted_at,
    }


def move_to_trash(paths: Iterable[str]) -> list[dict]:
    tr = _trash_root()
    results = []
    for rel in paths:
        source = sp.resolve_within(rel)
        if not source.exists():
            raise FileNotFoundError(f"项目不存在: {rel}")
        if source == sp.ROOT.resolve() or source == tr or tr in source.parents:
            raise ValueError("不能把素材根目录或回收站放入回收站")
        entry = Path(mkdtemp(prefix="entry-", dir=tr))
        try:
            metadata = {"original_path": sp.to_rel_path(source), "deleted_at": time.time()}
            (entry / "metadata.json").write_text(json.dumps(metadata, ensure_ascii=False), encoding="utf-8")
            source.rename(entry / "payload")
        except Exception:
            (entry / "metadata.json").unlink(missing_ok=True)
            entry.rmdir()
            raise
        results.append(_trash_info(entry))
    return results


def list_trash() -> list[dict]:
    return [_trash_info(entry) for entry in sorted(_trash_root().iterdir())
            if not entry.is_symlink()]


def restore_from_trash(trash_path: str) -> dict:
    """把回收站中的项目恢复到原目录，遇到同名项目时保留双方。"""
    entry = _trash_entry(trash_path)
    payload, original_rel, _ = _trash_details(entry)
    target = sp.resolve_within(original_rel)
    if target == sp.ROOT.resolve() or target == entry.parent or entry.parent in target.parents:
        raise sp.PathSecurityError("回收站恢复目标无效")
    target.parent.mkdir(parents=True, exist_ok=True)
    target = _unique_in_dir(target.parent, target.name)
    payload.rename(target)
    if payload != entry:
        (entry / "metadata.json").unlink()
        entry.rmdir()
    return file_info(target, sp.to_rel_path(target))


def purge_trash(trash_path: str | None = None) -> dict:
    if trash_path is not None:
        targets = [_trash_entry(trash_path)]
    else:
        targets = [_trash_entry(f"{TRASH_DIRNAME}/{entry.name}") for entry in _trash_root().iterdir()]
    for target in targets:
        sp.safe_delete(target)
    return {"deleted": len(targets)}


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
