[简体中文](https://github.com/JeffeyChou/siyuan-link-share/blob/main/README.zh-CN.md) · [Download](https://github.com/JeffeyChou/siyuan-link-share/releases/latest) · [Changelog](https://github.com/JeffeyChou/siyuan-link-share/blob/main/CHANGELOG.md)

# Link Share for SiYuan

Share one document from your self-hosted SiYuan workspace. A friend opens the link in a browser and gets a read-only page. A script or an agent requests **the same URL** with curl and gets Markdown, including local images and HTML embeds. Neither needs a SiYuan account.

**Requires the SiYuan web app (3.8.8+) and a [self-hosted reader](#set-up-the-reader).** The plugin ZIP contains the editor UI. The reader runs alongside SiYuan and needs read-only access to one directory. It has no kernel token or publishing API.

![A password-protected link in SiYuan and the resulting read-only page](docs/images/share-en.png)

## Share a document

1. Open a document and click the chain icon in the toolbar. You can also choose **Share this note** from the title icon menu or the document tree.
2. Select **1 hour**, **24 hours** (default), **7 days**, **One month** or **Forever**. By default, anyone with the link can read the snapshot. Choose **Password required** to restrict access.
3. Click **Create and copy link**. Send the password separately if you set one.

The link contains a random 16-character key. **Update snapshot** republishes the document without changing the key, password or expiry. You can keep editing privately between updates. Review exported block references, query results and attachments before you publish.

**All shares** lists active and expired links. Choose **Manage** to change the password, renew the link or revoke it. Selecting a new duration starts it when you save. A calendar month ends on the corresponding UTC date, clamped to the last day of the month.

![All shares in the editor and a Markdown response from curl](docs/images/manage-en.png)

## Read from a terminal or agent

Use **Copy curl command** in the plugin, or replace the sample URL below. The username for a protected link is always `share`. curl prompts for the password.

```sh
url='https://notes.example/s/k2whXJU1zZbQBpz4'

# Public link
curl -fsS "$url"

# Password-protected link
curl -fsS -u share "$url" -o note.md
```

| Request | Response |
| --- | --- |
| Browser with `Accept: text/html` or `?format=html` | Read-only page or password form |
| curl, `Accept: text/markdown` or `?format=md` | UTF-8 Markdown |
| Missing or incorrect password | HTTP 401 |
| Expired, revoked or unknown link | HTTP 404 |
| Too many password attempts | HTTP 429 |

Local `assets/` images, linked files and HTML iframe sources are embedded as Base64 data URIs. Remote URLs remain links. Embedded HTML dependencies are not fetched recursively. The page isolates iframes and blocks scripts, so interactive charts may look different. Treat downloaded Markdown and decoded attachments as untrusted input.

The limit is **16 MiB after encoding** and **128 distinct local files** per snapshot. A missing or oversized asset stops publication. The editor supports English and Simplified Chinese. The reader's built-in labels and password form are in Chinese.

## Set up the reader

You need an authenticated SiYuan workspace, HTTPS and control of the reverse proxy serving the editor. The following example uses Docker Compose on the same host as SiYuan.

### 1. Start the service

```sh
git clone https://github.com/JeffeyChou/siyuan-link-share.git
cd siyuan-link-share
cp .env.example .env
```

Edit `.env`. Set `SHARE_DIR` to the absolute **host** path of `{workspace}/data/storage/siyuan-link-share`. Create this directory as the workspace owner. Set `SHARE_UID` and `SHARE_GID` to that user's numeric IDs. Mount only the snapshot directory.

```sh
docker compose up -d --build reader
curl -fsS http://127.0.0.1:6817/s/_health
```

The health check should return `siyuan-link-share/v1`.

### 2. Route the public path

Forward `/s/*` on the **same origin as your editor** to the reader. Preserve the full path, query, `Accept` and `Authorization`. Disable caching for this path. Keep the editor and its APIs behind SiYuan authentication. For example, an existing Caddy site can use these handlers with the appropriate local ports.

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

On Linux behind a tunnel that terminates HTTPS, you can instead run `docker compose --profile gateway up -d --build`. The included Caddy gateway listens on `127.0.0.1:6818` by default. Point the tunnel there. Set `SIYUAN_PORT` to the existing kernel port and keep `ENTRY_PORT` distinct.

Check `https://your-domain/s/_health` from a signed-out browser. If you see a login page, check the proxy route and any upstream sign-in policy for `/s/*`.

### 3. Install the plugin

Extract [package.zip](https://github.com/JeffeyChou/siyuan-link-share/releases/latest/download/package.zip) into `{workspace}/data/plugins/siyuan-link-share/`. Refresh SiYuan and enable **Link Share** in the downloaded plugins list. Test with a sample document in a signed-out window.

## What stays on disk

The workspace stores plaintext snapshots and salted PBKDF2 password verifiers. Protect the directory and backups. **Deleting a source document or disabling the plugin leaves its links active.** Expired snapshots remain available for renewal. Revoke a link to stop serving it. Previously downloaded copies remain with their recipients. Review restored snapshots before reopening the reader after a backup restore.

## Development

Use Node.js 24+, npm and Python 3. The build produces `dist/` and a frontend-only `package.zip`. The server source is in `server/`.

```sh
npm ci
npm test
npm run build
```

## License

[MIT](https://github.com/JeffeyChou/siyuan-link-share/blob/main/LICENSE)
