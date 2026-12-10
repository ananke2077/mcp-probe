# 发布步骤（照抄即可）

> 本地已就绪：`main` 分支 6 个 commit、标签 `v0.1.0`、`origin` 已指向 `https://github.com/ananke2077/mcp-probe.git`、工作区干净、MinGit 在 `D:\dsh-workspace\_tools\MinGit\cmd\git.exe`。
> 下文 `<TOKEN>` 是占位符，**不要**把真实 token 写进任何文件。

## 第 1 步：建仓库

打开 <https://github.com/new>，逐项填：

| 字段 | 填什么 |
|---|---|
| Owner | `ananke2077`（默认就是） |
| Repository name | `mcp-probe`（全小写 + 连字符；不要 `mcp_probe`、`MCP-Probe`） |
| Description | `Behavior-level contract testing for MCP servers: 20 runtime probes, HTML/JSON reports, baseline regression` |
| Visibility | **Public** |
| Add a README file | **不勾** |
| Add .gitignore | **None** |
| Choose a license | **None** |

点 **Create repository**。建完停在 Quick setup 页面，**不要**点 "uploading an existing file"。

## 第 2 步：建推送用的 token

1. 打开 <https://github.com/settings/tokens/new?scopes=repo&description=mcp-probe>
2. Note 已预填 `mcp-probe`；Expiration 选 **30 days**；勾 **`repo`**
3. 点 Generate token，复制 `ghp_...`（只显示一次）

## 第 3 步：推送

在 PowerShell 里跑这一条（用户名 `ananke2077`，密码处粘贴 token）：

```powershell
& "D:\dsh-workspace\_tools\MinGit\cmd\git.exe" -C D:\dsh-workspace\mcp-probe push -u origin main --tags
```

期望看到：`To https://github.com/ananke2077/mcp-probe.git` + `branch 'main' -> 'main'` + `[new tag] v0.1.0`。

常见报错与处理：

| 报错 | 原因 | 处理 |
|---|---|---|
| `Authentication failed` | 密码处填了 GitHub 密码 | 改成 token |
| `could not read Username` | MinGit 没有凭据管理器 | 用带 token 的 URL 推一次：`git remote set-url origin https://ananke2077:<TOKEN>@github.com/ananke2077/mcp-probe.git`，推完改回无 token 的 URL |
| `Repository not found` | 仓库没建或名字拼错 | 回第 1 步核对 |
| `src refspec main does not match` | 不在 main 分支 | `git -C D:\dsh-workspace\mcp-probe branch -M main` |

推完验证：<https://github.com/ananke2077/mcp-probe> 能看到 40+ 文件、README 正常渲染、Actions 页有 `mcp-probe` 工作流。

## 第 4 步：发 npm

1. 建 token：<https://www.npmjs.com/settings/ananke2077/tokens/new>
   - Name：`mcp-probe-publish`
   - Expiration：30 days
   - Permissions：**Read and write**
   - Packages：**All packages**（首次新包选不到具体包）
2. 写认证文件（**已在 .gitignore 里，不会被提交**）：

```powershell
Set-Content -LiteralPath "D:\dsh-workspace\mcp-probe\.npmrc" -Value "//registry.npmjs.org/:_authToken=<TOKEN>" -Encoding utf8
```

3. 发布（本机没有 npm CLI，用运行时的 pnpm）：

```powershell
Set-Location D:\dsh-workspace\mcp-probe
& "C:\Users\lenovo\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe" "C:\Users\lenovo\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs" publish --access public --no-git-checks
```

常见报错与处理：

| 报错 | 处理 |
|---|---|
| `403 Forbidden` + 包名相似 | 改用 scoped：把 package.json 的 `"name"` 改成 `@ananke2077/mcp-probe` 再发 |
| `EOTP` / 要求 2FA | token 类型改选 **Automation**，或在 npm 设置里开启 "Bypass 2FA for automation" |
| `EPUBLISHCONFLICT` | 版本号已存在：改 `"version": "0.1.1"` 再发 |
| `no such file .npmrc` | 第 2 步没写成功，重写；注意路径必须在 mcp-probe 目录下 |

发布成功验证：<https://www.npmjs.com/package/mcp-probe>（约 1–2 分钟生效），以及：

```powershell
npx mcp-probe list-probes
```

## 第 5 步：发布后自检

- [ ] GitHub 首页 README 渲染正常，导航能进 `docs/`、`fixtures/`、`src/`
- [ ] Actions 页 `mcp-probe` 工作流无红色失败
- [ ] `reports/real8/report.html` 能在仓库里直接点开（GitHub 不渲染 HTML，需 Raw 下载；无所谓）
- [ ] npm 页面版本 `0.1.0`，`repository` 链接指回 GitHub
- [ ] 把两个链接发给 Harness 核对线上/本地一致性

## 备选：push 不通时用网页上传

1. 解压 `D:\dsh-workspace\mcp-probe-release.zip`（94 个文件）
2. 打开 <https://github.com/ananke2077/mcp-probe/upload/main>
3. 把解压后的**内容**（不是外层文件夹）全选拖进去，Commit message 填 `release: mcp-probe v0.1.0`
