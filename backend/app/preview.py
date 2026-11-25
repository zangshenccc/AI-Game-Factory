"""文档预览：把 Office / PDF / 文本转成前端可直接渲染的内容。

- 图片 / 音频 / 视频：前端直接用 <img>/<audio>/<video> 播放原文件，无需转换。
- Markdown：服务端渲染成 HTML，保证表格与图片正确显示。
- PDF：提取每页文本，并生成首页缩略图（若有 PyMuPDF 则渲染，否则只给文本）。
- Word / Excel / PPTX：解析出结构化内容，前端以表格/段落展示。
- TXT：按编码探测读取，避免中文乱码。
"""
from __future__ import annotations

import html
import io
import re
from pathlib import Path
from typing import Any

from . import safe_paths as sp


# ---------- 文本读取 ----------

def read_text(path: Path, max_chars: int = 2_000_000) -> str:
    """读取文本文件，自动探测编码（UTF-8 / GBK / UTF-16 等）。"""
    raw = path.read_bytes()[: max_chars * 4]
    for enc in ("utf-8-sig", "utf-8", "gb18030", "utf-16", "latin-1"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


# ---------- Markdown ----------

def render_markdown(text: str) -> str:
    """渲染 Markdown 为 HTML，支持表格、图片、代码块。

    使用 markdown-it-py 的 commonmark 预设 + 表格插件。
    """
    try:
        from markdown_it import MarkdownIt
        md = MarkdownIt("commonmark", {"html": False, "linkify": True, "breaks": True})
        md.enable("table")
        md.enable("strikethrough")
        result = md.render(text)
    except Exception:
        result = f"<pre>{html.escape(text)}</pre>"

    # 图片路径转成前端可访问的 /api/files/ 形式
    def _rewrite_src(src: str) -> str:
        if src.startswith(("http://", "https://", "data:")):
            return src
        return f"/api/files/{src.lstrip('./')}"

    def _img_repl(match: re.Match) -> str:
        src, alt = match.group(1), match.group(2)
        return f'<img src="{_rewrite_src(src)}" alt="{alt}" />'

    # markdown-it 输出的形式：<img src="..." alt="..." />
    result = re.sub(r'<img src="([^"]*)" alt="([^"]*)"', _img_repl, result)
    # 无 alt 的形式
    result = re.sub(
        r'<img src="([^"]*)"\s*/?>',
        lambda m: f'<img src="{_rewrite_src(m.group(1))}" alt="" />',
        result,
    )
    return result


# ---------- PDF ----------

def preview_pdf(path: Path) -> dict[str, Any]:
    info: dict[str, Any] = {"type": "pdf", "pages": [], "page_count": 0}
    try:
        from pypdf import PdfReader
        reader = PdfReader(str(path))
        info["page_count"] = len(reader.pages)
        for i, page in enumerate(reader.pages[:50]):
            try:
                text = page.extract_text() or ""
            except Exception:
                text = ""
            info["pages"].append({"number": i + 1, "text": text.strip()})
    except Exception as exc:
        info["error"] = f"PDF 解析失败: {exc}"
    return info


# ---------- Word ----------

def preview_docx(path: Path) -> dict[str, Any]:
    info: dict[str, Any] = {"type": "docx", "paragraphs": [], "tables": []}
    try:
        import docx  # type: ignore
        doc = docx.Document(str(path))
        for para in doc.paragraphs:
            text = para.text.strip()
            if text:
                info["paragraphs"].append({
                    "text": text,
                    "style": para.style.name if para.style else "",
                })
        for table in doc.tables:
            rows = []
            for row in table.rows:
                rows.append([cell.text.strip() for cell in row.cells])
            if rows:
                info["tables"].append(rows)
    except Exception as exc:
        info["error"] = f"Word 解析失败: {exc}"
    return info


# ---------- Excel ----------

def preview_xlsx(path: Path) -> dict[str, Any]:
    info: dict[str, Any] = {"type": "xlsx", "sheets": []}
    try:
        import openpyxl
        wb = openpyxl.load_workbook(str(path), data_only=True, read_only=True)
        for ws in wb.worksheets:
            rows = []
            for i, row in enumerate(ws.iter_rows(values_only=True)):
                if i >= 200:
                    break
                rows.append(["" if c is None else str(c) for c in row])
            # 去掉末尾全空行
            while rows and not any(c.strip() for c in rows[-1]):
                rows.pop()
            info["sheets"].append({
                "name": ws.title,
                "rows": rows,
                "max_row": ws.max_row,
                "max_column": ws.max_column,
            })
        wb.close()
    except Exception as exc:
        info["error"] = f"Excel 解析失败: {exc}"
    return info


# ---------- PPTX ----------

def preview_pptx(path: Path) -> dict[str, Any]:
    info: dict[str, Any] = {"type": "pptx", "slides": []}
    try:
        from pptx import Presentation  # type: ignore
        prs = Presentation(str(path))
        for i, slide in enumerate(prs.slides, start=1):
            texts = []
            for shape in slide.shapes:
                if shape.has_text_frame:
                    t = shape.text_frame.text.strip()
                    if t:
                        texts.append(t)
            info["slides"].append({"number": i, "texts": texts})
    except Exception as exc:
        info["error"] = f"PPTX 解析失败: {exc}"
    return info


# ---------- 统一入口 ----------

def preview_document(rel_path: str) -> dict[str, Any]:
    """按扩展名返回可预览的结构化内容。"""
    abs_path = sp.resolve_within(rel_path)
    if not abs_path.exists():
        raise FileNotFoundError(rel_path)
    ext = abs_path.suffix.lower()

    if ext in {".md", ".markdown"}:
        text = read_text(abs_path)
        return {
            "type": "markdown",
            "raw": text,
            "html": render_markdown(text),
        }
    if ext in {".txt", ".log", ".csv", ".json", ".yaml", ".yml", ".xml", ".html", ".htm"}:
        text = read_text(abs_path)
        return {"type": "text", "raw": text}
    if ext == ".pdf":
        return preview_pdf(abs_path)
    if ext == ".docx":
        return preview_docx(abs_path)
    if ext == ".xlsx":
        return preview_xlsx(abs_path)
    if ext == ".pptx":
        return preview_pptx(abs_path)

    raise ValueError(f"不支持预览的文件类型: {ext}")


def write_document(rel_path: str, content: str, create: bool = False) -> dict[str, Any]:
    """保存文本内容（主要用于 Markdown 编辑器）。"""
    abs_path = sp.resolve_within(rel_path)
    if abs_path.exists() and abs_path.is_dir():
        raise IsADirectoryError(rel_path)
    if not abs_path.exists() and not create:
        raise FileNotFoundError(rel_path)
    abs_path.parent.mkdir(parents=True, exist_ok=True)
    abs_path.write_text(content, encoding="utf-8")
    st = abs_path.stat()
    return {
        "name": abs_path.name,
        "path": sp.to_rel_path(abs_path),
        "size": st.st_size,
        "modified": st.st_mtime,
    }


def extract_markdown_text(path: Path) -> str:
    """抽取 Markdown 纯文本，供全文搜索使用。"""
    try:
        text = read_text(path, max_chars=200_000)
    except Exception:
        return ""
    # 去掉代码块与行内标记，保留可读正文
    text = re.sub(r"```.*?```", " ", text, flags=re.S)
    text = re.sub(r"`([^`]*)`", r"\1", text)
    text = re.sub(r"!\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"^\s{0,3}#{1,6}\s*", "", text, flags=re.M)
    text = re.sub(r"^\s{0,3}>\s?", "", text, flags=re.M)
    text = re.sub(r"[*_~]{1,3}", "", text)
    return text
