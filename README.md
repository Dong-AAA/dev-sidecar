# Dev Sidecar 网络代理助手

一个用于 DeepSeek Harness（DSH）的本地插件：在 DSH 的 **设置 → 网络代理助手** 中查看并修改当前 Windows 用户的系统代理，检测 GitHub 连通性，并给出排障建议。

## 功能

- 查看当前 Windows 用户系统代理（WinINET）的手动代理开关、代理地址、绕过列表，以及 PAC 自动配置脚本和自动检测设置。
- 保存代理地址并启用/停用系统代理；停用不会清空已保存的地址。
- 检测以下 HTTPS 连接，每个目标最多等待约 5 秒：
  - `github.com` 直连
  - `api.github.com` 直连
  - `github.com` 通过已保存的 HTTP/HTTPS 代理
- 根据检测结果给出建议，例如“代理可用但未启用”“系统代理已启用但代理不可用”。
- 提供一个 Agent 工具 `dev_sidecar_proxy`（`status` / `test` / `set_proxy`），与设置页共用同一套操作，方便在会话中排查或修改连接配置。`set_proxy` 会立即修改当前 Windows 用户的系统代理，只应在用户明确要求或同意时调用。

## 安装到 DSH

本插件源码位于本目录，可以通过 DSH 的插件管理从**本地目录**安装，不依赖 GitHub：

1. 打开 DSH，进入 **Plugins（插件）** 页面，选择 **Add plugin**。
2. 输入本目录的绝对路径，例如 `D:\DSH\dev-sidecar`。
3. 安装并启用后，打开 **Settings（设置）**，左侧会出现 **网络代理助手**。

也可以使用插件管理工具安装绝对路径。

## 使用限制

- 只支持修改 **Windows** 系统代理（当前用户的 WinINET 设置）。其他平台只能查看检测结果，不能修改代理。
- 修改的是系统代理，不是 DSH 专用代理。Git 和 pnpm 不一定会读取 Windows 系统代理；如果 DSH 安装 GitHub 插件时仍然超时，需要另行配置 Git 代理，或使用能接管全局流量的网络工具（如 TUN 模式）。
- 代理连通性检测只支持 HTTP/HTTPS 代理的 `CONNECT` 隧道；SOCKS 代理可以保存并在浏览器中生效，但本插件的检测会显示为跳过。
- 检测结果只反映执行检测那一刻的网络状况；单次失败不代表永久不可用。
- 本插件不启动任何代理软件，需要你自行准备并运行可用的本地或远程代理。

## 开发与测试

需要 Node.js 20 或更新版本：

```powershell
node --test test/plugin.test.mjs
```

测试只覆盖纯函数和 API 路由的校验路径，不会修改系统代理。真实代理开关与界面请安装到 DSH 后验证。

## 上游仓库

本目录的初始版本可作为 `https://github.com/Dong-AAA/dev-sidecar.git` 的源码，推送到 `main` 分支后即可在 DSH 中通过该 Git 地址安装（前提是本机能访问 `github.com`，且仓库包含 DSH 组合包声明）。
