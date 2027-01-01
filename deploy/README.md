# Instand 云端部署说明

后端是**纯 Node.js（零第三方依赖）**，`server/server.js` 可直接在任何 Node 18+ 环境或容器里跑。

## 关键环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | 8080 | 监听端口（云平台会自动注入） |
| `HOST` | 0.0.0.0 | 监听地址 |
| `DATA_DIR` | server/ 同级 | JSON 数据目录，云端应指向**持久化卷** |
| `ROOT_DIR` | 上一级 | 网页静态根目录 |

## 部署方式

### A. Docker（Oracle Cloud / 腾讯云轻量 / 任何 VPS）

```bash
# 仓库根目录执行
docker build -f deploy/Dockerfile -t instand .
docker run -d --name instand \
  -p 8080:8080 \
  -v /srv/instand-data:/data \
  -e DATA_DIR=/data \
  instand
```

### B. 直接跑 Node（无 Docker）

```bash
node server/server.js
# 环境变量：PORT=8080 DATA_DIR=/var/lib/instand
```

## 数据迁移

把所有 `server/*.json` 复制到 `DATA_DIR`（云端挂载卷），并在 `DATA_DIR/uploads/` 放历史上传文件。

## 前端指向

部署完成后把后端公网地址写进：

- `deploy_static/js/api-base.v2.js` 的 `window.__API_CANDIDATES__`
- `server/backend-candidates.txt`

前端每 20 秒巡检，失联会自动切换。

## 持久化提醒

`DATA_DIR` 必须挂持久卷，否则容器重建会丢用户/聊天/金融数据。
若平台只给无状态函数（Edge Functions / Workers），不能直接跑这个 `http` 服务，
需要改成 `export default { fetch(req,env){...} }` 形式，并把 JSON 文件换成 KV/数据库。
