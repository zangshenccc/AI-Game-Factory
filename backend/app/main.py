"""GameAssets 后端 API。

只监听本机 127.0.0.1，所有文件操作限制在 GameAssets 目录内。
"""
from __future__ import annotations

import io
import mimetypes
import os
import re
import time
from tempfile import NamedTemporaryFile
from pathlib import Path
from typing import Optional
from urllib.parse import quote

from fastapi import Body, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles

from . import file_service as fs
from . import preview as pv
from . import safe_paths as sp
from .models import (
    CopyRequest,
    DeleteRequest,
    ListResponse,
    MkDirRequest,
    MoveRequest,
    RenameRequest,
    SaveDocRequest,
    SearchResponse,
    TrashList,
)

app = FastAPI(title="GameAssets 管理工具", version="1.0.0")

# 本地开发，前端可能跑在不同端口
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:5173", "http://localhost:5173", "http://127.0.0.1:4173", "http://localhost:4173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

MAX_UPLOAD_BYTES = 512 * 1024 * 1024  # 单文件 512MB


def http_error(exc: Exception) -> HTTPException:
    if isinstance(exc, sp.PathSecurityError):
        return HTTPException(status_code=400, detail=str(exc))
    if isinstance(exc, FileNotFoundError):
        return HTTPException(status_code=404, detail=str(exc))
    if isinstance(exc, FileExistsError):
        return HTTPException(status_code=409, detail=str(exc))
    if isinstance(exc, (NotADirectoryError, IsADirectoryError)):
        return HTTPException(status_code=400, detail=str(exc))
    if isinstance(exc, ValueError):
        return HTTPException(status_code=400, detail=str(exc))
    return HTTPException(status_code=500, detail=str(exc))


# ---------------- 基础信息 ----------------

@app.get("/api/health")
def health() -> dict:
    return {
        "ok": True,
        "assets_root": str(sp.ROOT),
        "time": time.time(),
    }


@app.get("/api/tree")
def get_tree(path: str = Query("")) -> dict:
    """返回目录树（懒加载：只给当前层的子目录）。"""
    children = []
    try:
        parent = sp.resolve_within(path)
        for entry in sorted(parent.iterdir(), key=lambda p: p.name.lower()):
            if entry.is_dir() and entry.name != fs.TRASH_DIRNAME:
                children.append({
                    "name": entry.name,
                    "path": sp.to_rel_path(entry),
                    "parent": sp.normalize_rel_path(path),
                })
    except (OSError, ValueError) as exc:
        raise http_error(exc)
    return {"path": sp.normalize_rel_path(path), "children": children}


# ---------------- 目录与文件列表 ----------------

@app.get("/api/list", response_model=ListResponse)
def list_files(path: str = Query("")) -> ListResponse:
    try:
        return ListResponse(**fs.list_dir(path))
    except Exception as exc:
        raise http_error(exc)


# ---------------- 目录操作 ----------------

@app.post("/api/dirs")
def create_dir(payload: MkDirRequest) -> dict:
    try:
        with fs.MUTATION_LOCK:
            return fs.mkdir(payload.path, payload.name)
    except Exception as exc:
        raise http_error(exc)


@app.post("/api/rename")
def rename_item(payload: RenameRequest) -> dict:
    try:
        with fs.MUTATION_LOCK:
            return fs.rename(payload.path, payload.new_name)
    except Exception as exc:
        raise http_error(exc)


@app.post("/api/move")
def move_items(payload: MoveRequest) -> list:
    try:
        with fs.MUTATION_LOCK:
            return fs.move_many(payload.paths, payload.dest)
    except Exception as exc:
        raise http_error(exc)


@app.post("/api/copy")
def copy_items(payload: CopyRequest) -> list:
    try:
        with fs.MUTATION_LOCK:
            return fs.copy_many(payload.paths, payload.dest)
    except Exception as exc:
        raise http_error(exc)


@app.post("/api/delete")
def delete_items(payload: DeleteRequest) -> dict:
    """默认移入回收站；permanent=True 时永久删除。"""
    try:
        with fs.MUTATION_LOCK:
            if payload.permanent:
                count = fs.delete_permanently(payload.paths)
                return {"deleted": count, "permanent": True}
            items = fs.move_to_trash(payload.paths)
            return {"deleted": len(items), "permanent": False, "items": items}
    except Exception as exc:
        raise http_error(exc)


# ---------------- 回收站 ----------------

@app.get("/api/trash", response_model=TrashList)
def list_trash() -> TrashList:
    with fs.MUTATION_LOCK:
        return TrashList(items=fs.list_trash())


@app.post("/api/trash/restore")
def restore_trash(payload: dict = Body(...)) -> dict:
    trash_path = payload.get("trash_path", "")
    try:
        with fs.MUTATION_LOCK:
            return fs.restore_from_trash(trash_path)
    except Exception as exc:
        raise http_error(exc)


@app.post("/api/trash/purge")
def purge_trash(payload: Optional[dict] = Body(default=None)) -> dict:
    try:
        with fs.MUTATION_LOCK:
            return fs.purge_trash((payload or {}).get("trash_path"))
    except Exception as exc:
        raise http_error(exc)


# ---------------- 上传 ----------------

@app.post("/api/upload")
def upload(
    files: list[UploadFile] = File(...),
    path: str = Form(""),
    overwrite: bool = Form(False),
) -> dict:
    try:
        with fs.MUTATION_LOCK:
            dest_dir = sp.resolve_within(path)
            dest_dir.mkdir(parents=True, exist_ok=True)
            saved = []
            for upload_file in files:
                name = sp.sanitize_name(upload_file.filename or "unnamed")
                target = dest_dir / name
                if target.is_symlink():
                    raise sp.PathSecurityError("不能上传到符号链接")

                temporary = None
                try:
                    with NamedTemporaryFile(dir=dest_dir, delete=False) as staged:
                        temporary = Path(staged.name)
                        size = 0
                        while chunk := upload_file.file.read(1024 * 1024):
                            size += len(chunk)
                            if size > MAX_UPLOAD_BYTES:
                                raise HTTPException(status_code=413, detail=f"文件超过大小限制: {name}")
                            staged.write(chunk)

                    if overwrite:
                        temporary.replace(target)
                    else:
                        while True:
                            target = sp.unique_path(dest_dir / name)
                            try:
                                os.link(temporary, target)
                                break
                            except FileExistsError:
                                continue
                    saved.append(fs.file_info(target, sp.to_rel_path(target)))
                finally:
                    if temporary is not None:
                        temporary.unlink(missing_ok=True)
    except HTTPException:
        raise
    except (OSError, ValueError) as exc:
        raise http_error(exc)
    return {"saved": saved}


# ---------------- 文件读取 / 下载 ----------------

def _attachment_name(path: Path) -> str:
    encoded = quote(path.name, safe="")
    return f"attachment; filename*=UTF-8''{encoded}"


@app.get("/api/files/{rel_path:path}")
def get_file(rel_path: str, download: bool = False):
    """直接访问素材文件（图片/音视频/文本等）。"""
    try:
        abs_path = sp.resolve_within(rel_path)
    except sp.PathSecurityError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not abs_path.exists() or not abs_path.is_file():
        raise HTTPException(status_code=404, detail="文件不存在")

    media_type, _ = mimetypes.guess_type(abs_path.name)
    headers = {}
    if download:
        headers["Content-Disposition"] = _attachment_name(abs_path)

    # 文本类直接内联返回，避免浏览器下载
    if media_type is None or abs_path.suffix.lower() in {".md", ".markdown", ".txt", ".csv", ".json", ".yaml", ".yml", ".xml"}:
        media_type = "text/plain; charset=utf-8"

    return FileResponse(abs_path, media_type=media_type, headers=headers)


@app.get("/api/download/{rel_path:path}")
def download_file(rel_path: str):
    try:
        abs_path = sp.resolve_within(rel_path)
    except sp.PathSecurityError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not abs_path.exists() or not abs_path.is_file():
        raise HTTPException(status_code=404, detail="文件不存在")
    return FileResponse(
        abs_path,
        media_type="application/octet-stream",
        headers={"Content-Disposition": _attachment_name(abs_path)},
    )


# ---------------- 文档预览 ----------------

@app.get("/api/preview/{rel_path:path}")
def preview_file(rel_path: str):
    try:
        return pv.preview_document(rel_path)
    except sp.PathSecurityError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=415, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise http_error(exc)


@app.post("/api/save")
def save_file(payload: SaveDocRequest) -> dict:
    try:
        with fs.MUTATION_LOCK:
            return pv.write_document(payload.path, payload.content, payload.create)
    except Exception as exc:
        raise http_error(exc)


# ---------------- 搜索 ----------------

@app.get("/api/search", response_model=SearchResponse)
def search(
    q: str = Query("", min_length=0),
    scope: str = Query(""),
    content: bool = Query(True),
    limit: int = Query(200, ge=1, le=1000),
) -> SearchResponse:
    """按文件名搜索，可选同时搜索 Markdown 正文。"""
    needle = q.strip().lower()
    if not needle:
        return SearchResponse(query=q, hits=[], total=0)

    hits = []
    truncated = False

    # 1) 文件名匹配
    for abs_path, rel in fs.iter_all_files():
        if needle in abs_path.name.lower():
            hits.append({
                "name": abs_path.name,
                "path": rel,
                "kind": fs.classify(abs_path),
                "is_dir": False,
                "size": abs_path.stat().st_size,
                "modified": abs_path.stat().st_mtime,
                "match_type": "name",
                "snippet": None,
            })
            if len(hits) >= limit:
                truncated = True
                break

    # 2) Markdown 正文匹配
    if content and not truncated:
        for abs_path, rel in fs.iter_all_files():
            if abs_path.suffix.lower() not in {".md", ".markdown", ".txt"}:
                continue
            text = pv.extract_markdown_text(abs_path)
            if not text:
                continue
            low = text.lower()
            idx = low.find(needle)
            if idx == -1:
                continue
            start = max(0, idx - 40)
            snippet = text[start: idx + len(needle) + 60].replace("\n", " ").strip()
            hits.append({
                "name": abs_path.name,
                "path": rel,
                "kind": fs.classify(abs_path),
                "is_dir": False,
                "size": abs_path.stat().st_size,
                "modified": abs_path.stat().st_mtime,
                "match_type": "content",
                "snippet": snippet,
            })
            if len(hits) >= limit:
                truncated = True
                break

    hits.sort(key=lambda h: h["modified"], reverse=True)
    return SearchResponse(query=q, hits=hits, total=len(hits), truncated=truncated)


# ---------------- 静态前端 ----------------

FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if FRONTEND_DIST.exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{full_path:path}", response_class=HTMLResponse, include_in_schema=False)
    def spa(full_path: str):
        """单页应用回退：非 API 路径一律返回 index.html。"""
        candidate = FRONTEND_DIST / full_path
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(FRONTEND_DIST / "index.html")
