# GameAssets · 本地素材与资料管理工具

面向 AI Game Factory 的本地 Web 工具。用于集中存放微信小游戏开发过程中的
**图片 / 音频 / 视频 / 文档**素材，以及 AI 搜集整理的 Markdown 资料。

所有文件以**真实目录结构**保存在 `GameAssets/` 目录下，Codex 可直接访问该目录
读取、创建、修改文件，无需通过任何 API。

---

## 快速开始

### 1. 安装依赖

```powershell
# 后端
cd backend
python -m pip install fastapi "uvicorn[standard]" python-multipart pydantic `
    markdown-it-py pillow openpyxl pypdf python-docx pytest httpx

# 前端
cd ..\frontend
npm install
```

### 2. 启动

```powershell
# 终端 1 —— 后端
cd backend
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# 终端 2 —— 前端（开发模式，自动代理 /api 到后端）
cd frontend
npm run dev
```

浏览器打开 <http://127.0.0.1:5173>。

### 3. 生产模式（单端口）

```powershell
cd frontend
npm run build          # 产物输出到 frontend/dist
cd ..\backend
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

后端会自动托管 `frontend/dist`，此时只需访问 <http://127.0.0.1:8000>。

### 生成示例数据（可选）

```powershell
python backend/scripts/seed.py
```

---

## 功能一览

| 模块 | 能力 |
|---|---|
| 文件夹 | 新建、重命名、移动、复制、删除、多级目录、目录树懒加载 |
| 图片 | 批量上传、网格缩略图、大图预览 |
| 音频 | 上传、浏览器内试听 |
| 视频 | 上传、内嵌播放器 |
| 文档 | Markdown / PDF / TXT / Word / Excel / PPTX 预览 |
| Markdown | 分栏编辑器、实时预览、Ctrl+S 保存、表格与图片正常渲染 |
| 搜索 | 文件名 + Markdown 正文全文搜索，命中显示上下文片段 |
| 批量操作 | Ctrl/Shift 多选、批量删除、批量下载 |
| 交互 | 拖拽上传、右键菜单、网格/列表双视图 |
| 主题 | 浅色 / 深色切换，选择持久化到 localStorage |
| 回收站 | 删除默认进回收站，可恢复（**回到原目录**）或彻底删除 |

### 快捷键

| 按键 | 作用 |
|---|---|
| `Ctrl` / `Shift` + 单击 | 多选 |
| `Delete` | 删除选中项到回收站 |
| `F2` | 重命名选中项 |
| `Esc` | 取消选择 / 关闭弹窗 |
| `Ctrl+S` | 保存 Markdown |

---

## 目录结构

```text
AI-Game-Factory/
├── backend/
│   ├── app/
│   │   ├── main.py          # FastAPI 路由
│   │   ├── safe_paths.py    # 路径安全层（所有操作限制在 GameAssets 内）
│   │   ├── file_service.py  # 文件操作、回收站、遍历
│   │   ├── preview.py       # 文档解析与 Markdown 渲染
│   │   └── models.py        # 请求/响应模型
│   ├── scripts/seed.py      # 示例数据生成
│   └── tests/test_api.py    # 自动化测试（40 项）
├── frontend/
│   ├── src/
│   │   ├── App.tsx
│   │   ├── components/      # Sidebar / Toolbar / FileGrid / PreviewPanel ...
│   │   ├── lib/             # api.ts / types.ts / utils.ts
│   │   └── styles.css       # 双主题样式
│   └── dist/                # 构建产物
├── GameAssets/               # ← 真实素材目录（Codex 直接访问）
│   ├── 历史资料/
│   │   └── 金融数据/
│   │       ├── 比特币历史月价格.md
│   │       └── 英伟达历史月价格.md
│   ├── 游戏素材/
│   │   ├── 图片/
│   │   └── 音频/
│   ├── 设计文档/
│   └── .trash/               # 回收站（真实目录）
└── asset-studio/             # 早期版本（元数据索引模式），保留备查
```

---

## 给 Codex / AI Agent 的说明

**素材根目录**：`GameAssets/`

可以直接使用任何文件工具操作，无需调用本工具的 API：

```text
GameAssets/历史资料/金融数据/比特币历史月价格.md
GameAssets/历史资料/金融数据/英伟达历史月价格.md
```

约定：

- Markdown 资料用中文文件名，路径与内容都可被前端搜索命中
- 图片 / 音频 / 视频按 `类别_用途_序号` 命名（如 `货物_烤串_01.png`）
- 回收站是 `GameAssets/.trash/` 下的真实目录，前端不会展示该目录本身
- 本工具只监听 `127.0.0.1`，不对外网开放

若需要改用其他素材根目录，启动时设置环境变量：

```powershell
$env:GAMEASSETS_ROOT = "D:\某个\其他目录"
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

---

## 安全边界

所有文件操作（读写、删除、移动、复制）都经过 `backend/app/safe_paths.py`：

- 路径归一化后必须落在 `GameAssets` 内，否则拒绝
- 拒绝 `..`、绝对路径、盘符路径
- 通过 `Path.resolve()` 逐级解析，拦截符号链接逃逸
- 文件名清洗非法字符（`< > : " | ? * / \`），规避 Windows 保留名
- 删除操作额外校验目标必须是素材根的子项

对应的测试在 `backend/tests/test_api.py::TestPathSecurity`。

---

## 测试

```powershell
cd backend
python -m pytest tests/ -q          # 40 项后端测试

cd ..\frontend
npm run typecheck                    # TypeScript 类型检查
npm run build                        # 前端构建
```

覆盖范围：路径穿越防护、目录增删改查、上传去重、移动/复制（含嵌套自检）、
回收站删除与原位恢复、Markdown 渲染（表格、图片路径）、正文搜索、
文件下载、目录树。

---

## API 速查

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查 |
| GET | `/api/list?path=` | 列目录 |
| GET | `/api/tree?path=` | 子目录列表（懒加载） |
| POST | `/api/dirs` | 新建文件夹 |
| POST | `/api/rename` | 重命名 |
| POST | `/api/move` | 移动 |
| POST | `/api/copy` | 复制 |
| POST | `/api/delete` | 删除（`permanent=false` 进回收站） |
| POST | `/api/upload` | 上传文件 |
| GET | `/api/files/{path}` | 读取文件（内联） |
| GET | `/api/download/{path}` | 下载文件（附件） |
| GET | `/api/preview/{path}` | 文档预览内容 |
| POST | `/api/save` | 保存文本 / Markdown |
| GET | `/api/search?q=` | 搜索文件名与正文 |
| GET | `/api/trash` | 回收站列表 |
| POST | `/api/trash/restore` | 恢复（回原目录） |
| POST | `/api/trash/purge` | 彻底删除 |

交互式文档：<http://127.0.0.1:8000/docs>
