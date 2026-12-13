[English](https://github.com/JeffeyChou/siyuan-link-share/blob/main/README.md) · [下载](https://github.com/JeffeyChou/siyuan-link-share/releases/latest) · [更新日志](https://github.com/JeffeyChou/siyuan-link-share/blob/main/CHANGELOG.md)

# 链接分享

把自托管思源里的一篇笔记分享给朋友或 Agent。**同一条短链**，用浏览器打开是只读网页，用 curl 请求就能拿到 Markdown，连同本地图片和嵌入的 HTML 文件一起带走。访客无需登录思源。

**适用于思源 3.8.8 及以上的 Web 端，需要[自建阅读服务](#部署阅读服务)。** 插件安装包提供编辑器里的分享界面。阅读服务和思源部署在同一台服务器上，只读挂载快照目录，无需思源 API Token，也没有发布接口。

![在思源里设置分享密码和有效期，访客打开链接后阅读笔记](docs/images/share-zh-CN.png)

## 分享一篇笔记

1. 打开笔记，点顶栏的链环图标。也可以从文档标题图标菜单或文档树右键菜单选择「分享这篇笔记」。
2. 有效期可选 **1 小时、24 小时（默认）、7 天、一个月或永久**。默认持链接可读，也可选择「需要密码」。
3. 点「创建并复制链接」。如果设置了密码，建议通过其他渠道告知对方。

短链后缀是 16 个随机字符。你可以继续编辑原文，等内容准备好后再点**「更新快照」**。链接、密码和到期时间都会保留。分享前请检查导出内容，块引用、嵌入查询结果和附件也可能随正文公开。

**「全部分享」**列出有效和已过期的链接。点「管理」可以设置、更换或移除密码，续期或撤销分享。选择新的时长后从保存时重新计时。一个月按 UTC 自然月计算，遇到下个月没有对应日期的情况，取该月最后一天。

![统一管理三条不同访问权限的链接，并用 curl 读取带密码的笔记](docs/images/manage-zh-CN.png)

## 用 curl 或 Agent 读取

点「复制 curl 命令」，或把下面的示例地址换成实际链接。带密码的链接统一使用用户名 `share`，按终端提示输入访问密码即可。

```sh
url='https://notes.example/s/k2whXJU1zZbQBpz4'

# 公开链接
curl -fsS "$url"

# 带密码的链接
curl -fsS -u share "$url" -o note.md
```

| 请求或状态 | 返回结果 |
| --- | --- |
| 浏览器发送 `Accept: text/html`，或指定 `?format=html` | 只读网页或密码输入框 |
| curl、`Accept: text/markdown` 或 `?format=md` | UTF-8 Markdown |
| 未提供密码或密码错误 | HTTP 401 |
| 链接已过期、已撤销或不存在 | HTTP 404 |
| 密码尝试过多 | HTTP 429 |

本地 `assets/` 里的图片、文件链接和 HTML iframe 源文件会以 Base64 data URI 写入 Markdown。外部资源保留链接，HTML 内部依赖的其他文件不会递归打包。阅读页隔离 iframe 并禁用脚本，交互图表可能与原文显示不同。请提醒 Agent 将 Markdown 和解码后的附件视为不可信输入。

每篇快照编码后最多 **16 MiB**，最多包含 **128 个不同的本地文件**。资源缺失或超限会中止发布。插件界面支持简体中文和英文，访客阅读页的固定文字和密码表单使用中文。

## 部署阅读服务

请先为思源工作区设置访问授权码，确保 Web 端通过 HTTPS 访问，并确认可以配置该域名的反向代理。以下示例使用 Docker Compose，将阅读服务和思源部署在同一台主机上。

### 1. 启动服务

```sh
git clone https://github.com/JeffeyChou/siyuan-link-share.git
cd siyuan-link-share
cp .env.example .env
```

编辑 `.env`，将 `SHARE_DIR` 设置为 `{工作空间}/data/storage/siyuan-link-share` 对应的**宿主机绝对路径**。用工作区所属用户创建这个目录，再把该用户的数字 UID 和 GID 填入 `SHARE_UID`、`SHARE_GID`。只挂载快照目录。

```sh
docker compose up -d --build reader
curl -fsS http://127.0.0.1:6817/s/_health
```

正常情况下会返回 `siyuan-link-share/v1`。

### 2. 配置公开路径

在**思源 Web 端的同一域名**下，将 `/s/*` 原样转发给阅读服务，保留完整路径、查询参数、`Accept` 和 `Authorization`，并关闭该路径的缓存。思源编辑器和 API 继续使用原有鉴权。已有 Caddy 站点可以参考以下配置，按实际端口调整。

```caddyfile
handle /s/* {
    reverse_proxy 127.0.0.1:6817 {
        header_up -Cookie
    }
}
handle {
    reverse_proxy 127.0.0.1:6806
}
```

如果在 Linux 服务器上使用已处理 HTTPS 的公网隧道，也可以运行 `docker compose --profile gateway up -d --build`，将隧道指向随附的 Caddy 网关。网关默认监听 `127.0.0.1:6818`。用 `SIYUAN_PORT` 指定思源原有端口，确保网关的 `ENTRY_PORT` 与它不同。

用未登录的浏览器打开 `https://你的域名/s/_health`。如果出现登录页，请检查反向代理规则和隧道对 `/s/*` 的额外登录限制。

### 3. 安装插件

将 [package.zip](https://github.com/JeffeyChou/siyuan-link-share/releases/latest/download/package.zip) 解压到 `{工作空间}/data/plugins/siyuan-link-share/`，刷新思源，在集市已下载的插件中启用「链接分享」。建议先用一篇测试笔记创建链接，在未登录的窗口里验证。

## 快照与备份

快照在工作区内以明文保存，访问密码保存为加盐的 PBKDF2 校验值，请保护好工作区和备份。**删除原文档或停用插件后，已有链接仍然有效。** 过期记录会保留，方便续期。要停止分享，请主动撤销链接。已下载的副本无法收回。恢复旧备份可能同时恢复旧链接，请先核对分享列表，再开放阅读服务。

## 开发

使用 Node.js 24 及以上版本、npm 和 Python 3。构建会生成 `dist/` 和只含前端插件的 `package.zip`，阅读服务源码位于 `server/`。

```sh
npm ci
npm test
npm run build
```

## 许可

[MIT](https://github.com/JeffeyChou/siyuan-link-share/blob/main/LICENSE)
