# Rui Hub 用户管理系统

纯 Node.js 实现（http + crypto，无第三方依赖），托管静态页面并提供用户管理 API。

## 目录结构

```
G:\New RuiHub\
├── index.html          首页（登录/注册按钮 + 弹窗 + 界面）
├── js\auth.js          前端交互脚本（弹窗、登录状态、API调用）
└── server\             后端
    ├── package.json    包描述（npm start 可启动）
    ├── server.js       服务入口
    └── users.json      用户数据存储（JSON，随读写持久化）
```

## 启动

```
cd G:\New RuiHub\server
npm start
# 或直接
node server.js
```

服务监听 `http://127.0.0.1:8080`，同时提供静态页面与 API。

## 用户字段与规则

| 字段 | 必填 | 规则 |
|------|------|------|
| username | 是 | 全站唯一；3-20 位字母、数字或下划线 |
| uid | 自动生成 | 全站唯一；8 位随机数字，注册时由服务端分配 |
| nickname | 是 | 全站最多 3 人使用相同昵称；最长 20 字符 |
| email | 是 | 格式校验；全站唯一 |
| github | 否 | 可选；自动去掉开头 @ |
| password | 是 | 至少 6 位；PBKDF2 加盐哈希存储，不存明文 |

## API

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | /api/users/register | 注册 `{username,nickname,email,github?,password}` |
| POST | /api/users/login | 登录 `{account,password}`；account 支持用户名或 UID |
| GET | /api/users?username= | 按用户名精确查询 |
| GET | /api/users?uid= | 按 UID 精确查询 |
| GET | /api/users?email= | 按邮箱精确查询 |
| GET | /api/users/check | 注册前校验 `?username=&nickname=&email=`，返回占用与昵称计数 |
| GET | /api/users | 返回用户总数 `{total}` |

响应统一为 JSON：成功 `{success:true,...}`，失败 `{success:false,error:"原因"}`（HTTP 400/401/404）。

## 前端页面

- 右上角：注册 / 登录按钮；登录后显示昵称 + 退出按钮
- 登录弹窗：支持用户名或 UID + 密码
- 注册弹窗：用户名、昵称、邮箱（必填），GitHub（选填），两次密码
- 登录状态存于 sessionStorage（`rui_user_object`），刷新页面保持到会话结束

## 数据文件说明

用户数据保存在 `server/users.json`。服务启动时读取，注册时追加并写盘。删除该文件会重置用户数据（注意：服务运行时外部改动不会自动重载，需重启服务）。