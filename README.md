# JobTarget

[![main 分支 CI 状态](https://github.com/agentlinker/JobTarget/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/agentlinker/JobTarget/actions/workflows/ci.yml?query=branch%3Amain)

**岗位导向的面试准备教练**。把目标岗位的要求和你的经历发给 JobTarget，它会帮你找出优势和待补的地方，按可用时间安排每天的练习，再根据作答表现和面试复盘调整计划。

![JobTarget 的织布鸟，暖杏金色鸟身向前，赤陶红棕翅膀上扬](public/jobtarget-small.png)

织布鸟把一根根草叶编成巢。JobTarget 也把岗位要求、你的经历和每次练习的反馈编进同一份准备计划。标志选取它刚刚起飞的一刻，呼应你选定目标岗位后，开始今天的第一项练习。

> 这只织布鸟也捎来一份祝愿。每弄懂一个难点，每讲清一段亲身经历，你就多一分底气。愿你从容走进面试，在心仪的岗位上展翅高飞。

## 适合谁

JobTarget 面向正在准备具体岗位面试的人，覆盖校招、社招和转岗，也适用于技术、产品、运营等不同方向。

- **第一次参加校招**，手里有一份岗位说明（JD），但简历还没写好。你可以从一次课程项目、实习或社团活动讲起，看看哪些细节能用来回答面试官的问题。
- **准备跳槽或转岗**，做过不少项目，却拿不准目标岗位最看重哪段经历。可以把同一求职方向下几家公司的 JD 放在一个目标里，共用一份准备计划。
- **已经面过一两轮**，记得哪道题没答好，想趁下一场面试前有针对性地再练一次。

## 能解决什么问题

| 准备时的困惑 | 你可以在 JobTarget 里做什么 |
| --- | --- |
| 这份 JD 要求很多，我已经具备哪些能力？ | 把岗位要求与自己的经历逐项对照，区分能举例说明的优势、还缺少证据的能力，以及需要练习的知识点。 |
| 距面试只剩两周，今晚的半小时该花在哪儿？ | 让教练按可用时间起草计划，在「复习计划」核对任务和甘特图。启用后，从「今天」查看任务、记录实际投入，来不及时再调整排期。 |
| 这段经历我写得出来，面试时能讲清楚吗？ | 请教练根据 JD 追问，在聊天里作答，再对照原答看反馈。即使还没有复习计划，也可以先练一道题。 |
| 上一场面试卡住了，下一场怎么准备？ | 在「面试复盘」记下实际提问、当时的回答和收到的反馈，选一项薄弱处补练，再用另一种问法检验进步。 |

下面四张 Mac 界面截图来自同一个虚构的服务端社招案例。候选人做过订单服务，每天有 40 分钟准备技术面试，想把支付回调重复通知时的处理过程讲清楚。

**聊天欢迎页** · 从做过的项目开口：支付平台可能多次发送同一笔支付的通知，该从哪里开始准备？

![服务端社招聊天欢迎页，候选人以订单服务的支付回调经历开始准备](docs/assets/backend-orders-chat-welcome.png)

**复习计划** · 候选人已完成岗位要求拆解，正在梳理支付回调链路，随后练习幂等与异常重试。甘特图标出了三项任务的排期和依赖。

![服务端社招复习计划甘特图，依次展示拆解岗位要求、梳理支付回调链路和练习幂等与重试](docs/assets/backend-orders-review-gantt.png)

**聊天作答评估** · 面对“怎样保证积分只加一次”，候选人回答先查订单状态。教练指出两个并发请求可能同时读到“未支付”，接着用条件更新的行数和积分写入失败两种情况追问。对话由本机模拟模型演示。

![支付回调作答评估，教练根据候选人的原答追问并发更新和事务回滚](docs/assets/backend-orders-chat-assessment.png)

**面试复盘** · 技术一面把场景推进了一步：事务已提交，成功响应却丢了，再次收到回调怎么办？候选人记下当时的回答，把面试官关于事务边界的反馈与自己的推断分开，并为这道题安排了面后补练。

![订单服务技术一面的复盘，含当时回答、面试官口头反馈、个人推断及已安排的补强任务](docs/assets/backend-orders-interview-retro.png)

## 第一次怎么用

[下载 v0.1.0 · Apple Silicon Mac（ZIP）](https://github.com/agentlinker/JobTarget/releases/download/v0.1.0/JobTarget-0.1.0-macos-arm64.zip) · [首次打开说明与 SHA-256 校验值](https://github.com/agentlinker/JobTarget/releases/tag/v0.1.0)

解压后，将 `JobTarget.app` 拖入「应用程序」并打开。首次启动如遇开发者验证提示，请参阅上方发布说明。从源码体验可跳到[本地开发与打包](#本地开发与打包)。开始聊天前，准备一个模型服务商的 API Key 和一份你感兴趣的岗位说明即可。

1. **连接模型。** 打开「模型设置」，选择 OpenAI、Anthropic、DeepSeek 或自定义服务。使用厂商预设时，填入 API Key，点击「连接并开始聊天」。验证通过后会回到会话。连接测试和后续对话按服务商规则计费。
2. **告诉教练你要准备什么。** 在「教练」里贴入 JD，附上简历，或直接讲一段真实经历，再说说面试时间和每天能用多久。教练会在对话里询问还缺的信息。核对后点「确认保存」，顶部对应的准备项会打勾。
3. **拿到今天的第一项练习。** 请教练对照岗位和经历，说明最值得先练什么、为什么。你可以直接在聊天里回答，也可以先让它起草复习计划，核对时间安排后再启用。

沿用上面的服务端社招案例，贴上岗位说明后，可以这样开口：

> 我准备面试服务端开发，每天有 40 分钟。我做过订单服务的支付回调，想练习怎么讲清重复通知和异常重试。先从哪里开始？

### 我的资料存在哪里？

目标、简历、作答、评估和聊天原文保存在本机。资料在什么时候会发给模型服务，取决于你正在做什么。

| 操作 | 哪些内容会发给所选模型服务 |
| --- | --- |
| 导入文本型 PDF 简历 | 在本机提取文字并供你核对。之后和教练讨论这份简历时，读取到的正文可能进入对话请求。 |
| 测试模型连接 | 文本测试发送固定测试提示。流式工具测试使用合成参数和随机校验码，两项测试都无需读取简历或聊天记录。 |
| 发送消息或切换服务商后续聊 | 请求包含本轮消息和相关会话历史或摘要。教练按需读取的岗位、经历、原答和历史讨论片段会随工具结果发回模型；使用图片输入时也会发送处理后的图片。 |
| 自动生成标题或压缩长对话 | 标题请求使用开场消息的摘录，摘要请求使用待压缩的历史内容。压缩后本机仍保留可搜索的原文。 |

开始对话前可以先核对当前目标和服务商。服务商收到内容后的留存方式取决于该服务的政策。API Key 用于请求鉴权，手动保存的密钥以明文保存在本机模型配置库。「数据管理」导出的业务备份不含这份配置库，但包含简历、聊天等个人资料；复制整个应用数据目录也会复制密钥。

## 本地开发与打包

在 Apple Silicon Mac 上准备 Node.js（可使用 24.x）、Rust 和 Xcode Command Line Tools。从仓库根目录运行：

```sh
npm ci
npm run tauri -- dev
```

生成个人试用包：

```sh
npm run tauri -- build --bundles app
```

默认产物位于 `src-tauri/target/release/bundle/macos/JobTarget.app`。

### 生成并验收本地分发 ZIP

在 Apple Silicon Mac 上用 Python 3.8+ 运行以下命令。参数为本机 Git 能解析的标签或提交；本例使用 v0.1.0 的源码提交。

```sh
python3 scripts/release-mac.py da05c40
```

脚本在临时目录中导出该提交、安装锁定的 npm 依赖，并为 Rust 和原生编译器映射本机路径。正式包使用 ad-hoc 签名，ZIP 解压后检查文件内容、构建路径、签名、arm64 架构和版本。脚本另建带 smoke 功能的测试包，运行三协议和默认桌面冒烟，期间会打开测试窗口。

全部通过后，终端会打印本次新建的 `release/` 子目录中的 ZIP 路径。可在该子目录运行 `shasum -a 256 -c SHA256SUMS` 复核。重复运行会生成独立目录；整个流程只生成本地产物，没有 Git 推送或 GitHub 发布步骤。

界面使用 React，TypeScript Agent 负责组装上下文和多轮工具调用。模型接入支持 OpenAI Chat Completions、OpenAI Responses 和 Anthropic Messages。Tauri 的 Rust 层负责原生网络请求、本地工具和 SQLite 持久化。自动压缩使用所选模型的有效上下文窗口和所属连接的阈值，聊天原文保留供检索。详见 [Agent 架构](docs/20261128-222423-tauri-agent-architecture.md)和[模型接入说明](docs/20261129-233623-model-access-and-chatgpt-oauth.md)。

Mac 试用版的数据目录为 `~/Library/Application Support/com.agentlinker.jobtarget.tauritrial/`。业务数据位于 `workspace.sqlite`，模型连接与密钥位于 `models.sqlite`。

### 发布后核对公开下载入口

待 `main` 上的 README 下载入口更新后，在工作流页面点击 **Run workflow**，选择 `main`，填写最新正式标签、打包所用的完整提交 SHA 和上传前记录的 ZIP SHA-256。[打开 Verify published release](https://github.com/agentlinker/JobTarget/actions/workflows/verify-release.yml)

GitHub Actions 依次执行两步。

1. **摘要回归测试**使用本地样本验证完整摘要能通过，并检查缺行、下载链接错误、SHA-256 截断或缺少 `GITHUB_STEP_SUMMARY` 时是否报错。
2. **线上发布核对**在回归测试通过后执行。打开运行页的 **Summary → verify summary**，即可看到 README 下载入口、标签对应的提交、Latest 跳转结果和回下载 ZIP 的完整 SHA-256。

在仓库根目录使用 Python 3.8+ 即可运行同一组离线测试。

```sh
python3 -B scripts/test_verify_release_summary.py -v
```

本地核对线上 Release 还需要 curl 和网络连接。以下示例使用 v0.1.0 的构建提交和实际上传 ZIP 的摘要。

```sh
python3 scripts/verify-release.py v0.1.0 \
  --commit da05c402729b834a72cd1b692c8b96b9ad890b92 \
  --sha256 c61da1acd75b23a55c2e26a2ab481271715db8db1fca022dd30a04b6066c3304
```

脚本匿名读取公开 main 的 README、标签、Release 附件和 About Website，跟随 Latest 跳转，并从 README 的直链将 ZIP 下载到临时目录，比较字节数及 SHA-256。全部通过时输出摘要并以 0 退出；任一环节失败会指出原因并以非零状态退出。该命令用于核对当前最新版本，发新版后应改用新版参数。

## 验收

安装依赖后，可用本机模拟模型服务和临时数据库运行桌面冒烟。以下命令从仓库根目录执行，会打开测试窗口：

```sh
npm run tauri -- build --debug --features smoke --bundles app
codesign --force --sign - src-tauri/target/debug/bundle/macos/JobTarget.app
export JT_SMOKE_BINARY="$PWD/src-tauri/target/debug/bundle/macos/JobTarget.app/Contents/MacOS/jobtarget"
npm run smoke
```

主冒烟覆盖教练对话、工具调用、取消与重启、作答评估、目标导航和材料导入。排查特定功能时，可沿用上面的测试包单独运行：

| 检查范围 | 命令 |
| --- | --- |
| [三种模型协议、流式回复与工具续接](docs/20261129-233623-model-access-and-chatgpt-oauth.md#验证三种协议的流式工具调用) | `node scripts/protocol-smoke.mjs` |
| 厂商预设与模型选择 | `node scripts/preset-smoke.mjs` |
| 流式对话中断恢复 | `node scripts/stream-recovery-smoke.mjs` |
| 作答、评估与补练恢复 | `node scripts/practice-recovery-smoke.mjs` |
| 上下文压缩、原文检索与草稿恢复 | `node scripts/memory-smoke.mjs` |

[项目文档目录](docs/20261116-001143-documentation-index.md)

## 许可与品牌使用

本项目自有源码和公开文档采用 Apache-2.0。你可以使用、修改和分发代码，包括用于商业产品。分发时请遵守[许可证](LICENSE)中的声明保留等要求。第三方组件和素材各自适用其原有许可。

JobTarget 名称和织布鸟 Logo 用于标识本项目。织布鸟图稿及应用图标的使用范围如下。

- 介绍、评测、教学或说明兼容性时，可以使用 JobTarget 名称、展示原样 Logo 和界面截图，并清楚标明所指的项目。保留源码副本中的原始图标、在本地构建和测试也可以。
- 发布独立修改版时，可以注明「基于 JobTarget」，请为应用、图标和商店页面使用自己的品牌，让用户能辨认发布者。
- 将 JobTarget 名称或织布鸟 Logo 用作另一款产品的品牌、商店标识，或宣称获得本项目官方授权或背书，须另行获得相应权利人的许可。Apache-2.0 的代码授权不包含此类品牌授权。
