# Instand 后端：纯 Node.js，无第三方依赖
FROM node:20-alpine

WORKDIR /app/server

# 仅拷贝后端代码（无 node_modules 依赖）
COPY server/server.js ./server.js

# 数据目录：挂载持久化卷到 /data，容器重启不丢数据
ENV DATA_DIR=/data
ENV PORT=8080
ENV HOST=0.0.0.0
ENV NODE_ENV=production

# 网页静态资源（可选：让同一容器也能托管前端）
COPY . /app

RUN mkdir -p /data/uploads
VOLUME ["/data"]
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "require('http').get('http://127.0.0.1:8080/api/site/config',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"

CMD ["node", "server.js"]
