# 源码导读与测试说明

使用和安装见 [README](./README.md)。本文面向需要追踪一次压缩、调整策略或适配其他 DSH 版本的开发者。当前验证环境为 Windows 桌面版 DSH `0.3.0-rc.4`，插件版本 `1.0.0`。

## 模块与入口

| 文件 | 职责 | 阅读入口 |
| --- | --- | --- |
| [package.json](./package.json) | 声明本地包、DSH 入口、客户端依赖和导出资源 | `exports`、`dsh.bundle`、`dsh.client` |
| [cordis.patch.yml](./cordis.patch.yml) | 在独立的 `compaction` 服务域中挂载原生 Basic 后端和插件 | `auto: false` 只关闭该后端的自动触发，宿主原有的 Token 策略继续运行 |
| [policy.js](./policy.js) | 从会话事件恢复状态，汇总请求，选择安全的摘要区间 | `fold`、`targetCount`、`assistantCount`、`selectRange` |
| [index.js](./index.js) | 解析配置，注册会话投影，在步骤开始和错误处理期间决定是否压缩、重试或自动继续 | `Config`、`currentConfig`、`definition`、`apply`、`ensure`、`continueTask` |
| [client.js](./client.js) | 为设置页和插件详情页注册同一个 React 编辑器，处理校验、撤销、保存和版本冲突 | `Editor`、`parse`、`save`、`autoValue` |
| [zh.json](./locale/zh.json)、[en.json](./locale/en.json)、[icon.svg](./icon.svg) | 插件管理器展示的标题、介绍和图标 | 表单内文案另见 `client.js` 的 `strings` |
| [config.example.json](./config.example.json) | 文件模式下的完整默认配置 | 修改时同时检查表单、宿主默认值和文档 |

## 跟踪一次请求

```text
会话日志 ── fold ──► 各 Provider 已结算次数、压缩事务状态
                               │
agent/pre-step ── 获准进入且 Provider 在列表内
                               │
                   读取当前配置和有效历史
                               │
             次数或历史达到阈值？ ── 否 ──► 继续请求
                               │ 是
                selectRange 寻找工具配对完整的区间
                               │
             compactRegion 调用原生摘要并提交替换
                               │
                  核对事务成功和历史缩减
                               │
                继续步骤，或按失败策略处理
```

### 1. 从日志恢复，按当前列表汇总

`definition` 使用投影键 `localProviderTurnCompact` 和状态版本 `2`。`request/header` 保存当前 Provider。`assistant/message` 优先采用消息来源里的 Provider，缺失时回退到请求头。`assistant/attempt` 使用请求头。两者各为对应 Provider 增加一次计数。

`fold` 记录所有 Provider，`targetCount` 只汇总当前列表。假设一次成功压缩之后 A 有 30 次、B 有 15 次，将列表从 `[A]` 改为 `[A, B]`，下次判定会看到 45 次。无需重写历史。已完成请求的计数可以从日志恢复，进行中的重试额度和并发锁只保存在进程内。

### 2. 判断是否需要摘要

`agent/pre-step` 先等待其他处理器给出步骤决策。只有 `enter` 并且本次目标 Provider 在配置列表内时，才进入 `ensure`。同一会话已有压缩在执行时，后来者等待该操作。以下任一条件成立即尝试压缩。

- `targetCount >= threshold`
- `assistantCount >= max(threshold, 22)`

例如阈值为 95，刚压缩后保留 20 条助手消息。若再新增 75 条助手消息，历史保护就可能先于请求计数触发。阈值为 10 时，保留目标缩为 9 条。下限 22 仅适用于历史保护。

### 3. 保护工具配对并识别提交

`selectRange` 按当前 `session.surface.nodes` 的位置从后向前扫描。摘要会以较新的事件序号替换较早的内容，直接按事件序号排序会破坏第二轮压缩的顺序。插件跳过开头的系统消息，尽量保留最近回复及其前面的用户输入，通过 `toolPairingBalancedBefore` 将边界移到完整工具调用之前。没有安全区间时返回 `null`。

`fold` 按 `compactionId` 跟踪 `compaction/start` 和 `compaction/summary`。紧跟摘要的 `user/message` 必须执行匹配区间的 `replace`，并引用对应的开始和摘要事件。最后收到无错误的 `compaction/end` 才清空各 Provider 的计数。`ensure` 还会检查原生调用返回值、成功次数和压缩后的助手消息数量，以识别已提交但没有实际缩减的情况。

### 4. 区分摘要失败和业务请求失败

- `compaction/summary-error` 是同步钩子。返回布尔值决定是否重试，不能返回 Promise。额度按会话保存，在 `compaction/end` 清除。
- `agent/request-error` 先尊重宿主已有决策。如果其他处理器已决定重试，列表内的请求会再执行一次 `ensure`。如果没有决策，插件才按错误码、文案和该回合该步骤的剩余额度决定是否提出重试。插件自行提出重试的分支不会再次调用 `ensure`。
- `continue` 允许请求继续，仍可能收到上游的长度错误。`stop` 会抛出错误。常规 `pre-step` 分支在未取消时把已领取的输入放回队列。取消信号会终止当前操作。

### 5. 上游重试耗尽后自动继续

上游重试发生在同一步里，历史不变；自动继续发生在失败的那一轮结束之后，新增一条用户消息并开始新的一轮。两者次数独立。

`agent/request-error` 在重试额度用尽后调用 `continueTask`。它先排除三类情况：`autoContinue` 关闭或次数为 0、Provider 不在 `autoContinueProviders` 里、失败码是终止码（`TERMINAL_CODES`）或文案不像瞬时错误。通过后按会话记一次连续继续，并把待发消息放进 `pendingContinue`。

消息不能在这里直接发：驱动只在轮次边界领取队列，而失败轮次仍在运行时送入的唤醒不会被锁存（`ReactLoopAgent.wakeDriver` 只对 `maintenance` 或已中止的活动锁存）。所以插件监听 `agent/status`，在 `idle` 跃迁时用 `agent.followup()` 补发。`session/event` 在 `turn/end` 为 `aborted` 时清掉待发消息，用户按停止的轮次不会被继续。

补发内容与用户手输一致：`createUserMessage` 的等价结构 `{ id, role: 'user', content: [{ type: 'text', text: '继续完成任务' }], source: { kind: 'user' } }`。宿主自己的 `createUserMessage` 来自 `@deepseek-ai/dsh-llm`，链接安装时插件目录解析不到它，因此 id 由 `randomMessageId()` 生成。

连续继续次数按会话保存：`turn/end` 为 `completed` 或 `max-tokens` 时清零，所以任务跑通之后再失败会重新获得次数。补发前若 `agent.inbox.nextTurn` 已有用户排队的新消息，则跳过本次并归还次数；宿主在失败轮次结束后不会主动领取排队输入，所以那种情况下要等用户下一次发送才会继续。

## 配置如何生效

`client.js` 通过 `ctx.configForms.get('provider-turn-compact')` 读取快照。保存时只提交草稿改动过的字段，并附上第一次编辑时的 `revision`。快照版本变化后，旧草稿不能直接覆盖新值。撤销草稿即可读取最新设置。

宿主把十个 `.volatile()` 字段解析为可更新的引用。其中六个驱动压缩逻辑，由 `currentConfig` 重新读取并保留上一次有效配置；`checkButton` 只决定悬浮按钮是否渲染，不进入压缩配置；`autoContinue`、`autoContinueProviders`、`autoContinueRetries` 组成自动继续配置，同样由 `currentConfig` 读取。文件模式在模块加载时选定，检查文件修改时间后通过相同的校验逻辑读取配置。表单与文件的优先级见 [使用说明](./README.md)。

表单里自动继续是一行三项：Provider 列表输入框、继续次数输入框和开关按钮。`parse` 对 `autoContinueProviders` 接受英文逗号、中文逗号和顿号，去空格、去重，并允许空列表（空列表不会匹配任何 Provider）；`autoContinueRetries` 走 0–5 的整数校验；开关按钮把 `autoContinue` 的草稿值在 `true`/`false` 之间切换，仍由「保存设置」提交。

宿主半侧和浏览器半侧来自同一份源码，但宿主在启动时就把 `index.js` 加载进内存。插件更新后若没有重启 DSH，浏览器会拿到新的 `client.js`，宿主的 Config schema 却还是旧的，保存新字段会被 `dsh-settings` 的 `isVolatilePath` 校验拒绝，前端只看到笼统的「保存失败」。`Editor` 用 `state.base` 是否包含 `autoContinue` 判断宿主版本：旧宿主时这一行显示红色提示并禁用三个控件，避免用户填完才发现保存不了。

## 如何验证改动

在源码目录执行 `npm test`。运行器 [run-tests.cjs](./run-tests.cjs) 使用 DSH 的 Node 环境，在独立进程中运行每组测试。首个进程启动失败或非零退出都会令命令失败。测试使用本地模型或摘要替身，部分测试会在系统临时目录创建会话和配置。

| 用例 | 重点检查 |
| --- | --- |
| [test-native.cjs](./test-native.cjs) | 94、95、96 次边界，Provider 精确匹配，并发、取消、失败、日志重放和工具配对 |
| [test-loop.cjs](./test-loop.cjs) | 真实 DSH Agent 循环中的 95 次工具调用，切换三个模拟 Provider，压缩后继续并重新打开会话 |
| [test-pressure.cjs](./test-pressure.cjs) | 独立 Token 压力后端完成摘要后，共享计数归零 |
| [test-config.cjs](./test-config.cjs) | 同一进程内改写文件、切换 Provider、阈值下限、非法配置回退 |
| [test-resilience.cjs](./test-resilience.cjs) | 空摘要、临时故障、终止码、重试上限和无安全区间时的两种策略 |
| [test-continue.cjs](./test-continue.cjs) | 真实 Agent 循环中的自动继续：一次瞬时上游失败后补发并完成任务；连续三次失败只继续两次；成功轮次补满次数；列表外的 Provider、终止码和次数为 0 都不继续 |
| [test-settings.cjs](./test-settings.cjs) | 十个字段均为 `.volatile()` 且根对象保持普通，阈值从 10 改为 7，切换 Provider 后同一实例的触发边界，表单模式下自动继续的默认值。此测试使用 Loader 的内部方法 `_commitVolatile`，升级宿主时需核对接口 |
| [test-probe.cjs](./test-probe.cjs) | 检测路由只在 `/_ptc` 注册一次、要求已认证且必须是处理器路由；目录接口原样返回宿主模型目录与失败 Provider；可用、预算截断、仅推理、空回复、中继错误、中止、抛错、未结束八种流各自归类；错误方法、空目标、无法解析的请求体被拒；单次上限 200；卸载后路由消失 |
| [test-http.cjs](./test-http.cjs) | 用真实 `@deepseek-ai/dsh-host-webserver` 起服务并发送真实 HTTP 请求：已认证的 POST 能取到目录、能流式拿到逐条判定；GET 返回 405、空目标 400、未知路径 404；未认证调用被宿主在处理器之前拒绝；卸载后路由从运行中的服务消失。这条用例专门覆盖「资源路由只接受 GET/HEAD」这类宿主规则 |
| [test-checker.cjs](./test-checker.cjs) | 用替身 React 与替身 `fetch` 驱动真实 `client.js`：按钮常驻、面板默认关闭；打开即读取目录并按配置的 Provider 预选；读取失败的 Provider 单独列出；清空禁用按钮、全选与分组勾选只影响自身模型；提交只发已勾选组合；逐条绘制结果、失败码与耗时；页脚汇总并在结束后恢复按钮；传输失败不卡在检测中；空错误响应显示 HTTP 状态而非解析异常。开关部分：关闭即整体移除悬浮入口、重新打开后按钮回来且文字是独立竖排元素、样式含 `writing-mode: vertical-rl` 与纵向排列、面板打开时关开关会一并关闭、设置表单在六个压缩字段之后列出该开关、保存写入布尔值、重置为默认值把它恢复为开 |

[verification-checklist.json](./verification-checklist.json) 是额外的 Windows 检查清单，供兼容的外部验证器读取。`R1–R7` 对应计数、摘要和恢复，`R8` 检查后端配置，`R11` 与 `R12` 对应配置和容错。运行 `npm test` 不依赖该验证器。测试结果文件可能包含本机路径，仅供本地排查。

**界面检查**　在测试用的 DSH 配置中，分别打开设置页和插件详情页，修改阈值和 Provider 后先撤销，确认两个值恢复。再次修改并保存，重新打开两个入口核对值。已有草稿时从另一窗口更新，应出现冲突提醒。自动测试没有覆盖完整桌面交互。

**证据范围**　离线测试可验证宿主事件和插件策略，不能推断真实 Provider 的内部计数、隐式重试、账单、摘要质量或服务可用性。排查真实问题时请注明 DSH 版本、阈值、是否启用了文件模式，以及去除敏感信息后的错误码和复现步骤。
