# opencli-plugin-douyin-pro

## 0.1.1-xunke.1 候选版

本分支基于 [WrBug 原仓库](https://github.com/WrBug/opencli-plugin-douyin-pro/tree/139e3ee6bf9058260632473e22d6e411cf0df4b6) 的 0.1.0，保留原许可。开发时使用 OpenCLI 2.1.0。不要同时安装两个同名版本。

### 读取

原有六条读命令沿用原参数和列。首次解析评论 ID 和游标时保留长十进制整数，避免相邻 ID 在去重前发生舍入。按作品、根评论及实际展开的楼层合并已有回复、浏览器对同一请求捕获的原始响应及可见内容。JSON 另带 `root_id`、`reply_id`、`reply_to_reply_id`。缺少直接目标时不补造标识。只有正文、缺少稳定身份或未确认页界时，内容仅供展示。达到数量上限不能证明已读完整列表。

```sh
opencli douyin comments --video '<作品ID>' --limit 5
opencli douyin comment-replies --video '<作品ID>' --comment-id '<根评论ID>' --limit 5
```

### 受控写入

本版保留原命令名，禁止从普通命令行直接发布。未扩展的 OpenCLI 页面不会获得执行权限。请勿在终端中输入文案或账号标识。

- 受控宿主在已确认的独立作品标签页上调用注册的 `comment-post` 或 `comment-reply`。宿主需要提供 `senderId`、`evaluateOnce` 和 `submitOnce` 三个方法。在授予一次性提交许可前，宿主负责核实用户已确认的目标、账号、版本以及联系限制。
- 共用参数为 `video, work_id, url, sender, text`。回复还需要 `comment_id, uid, original, parent_id`，回复一级评论时父层留空。昵称或片段不足以确定回复对象。
- 预检检查作品、身份、草稿、附件和目标唯一性。输入后及实际提交前重查编辑器、正文、楼层和目标。已确定未执行时返回 `manual`。触发后只返回 `unknown`、点击时间和既有评论 ID。由宿主独立核对同页请求与新记录。发生异常或回执缺失时不自动重试。
- 需要单独验证目标环境和页面类型。离线测试不能证明平台已受理或对他人可见。

### 开发与验证

```sh
npm ci --ignore-scripts
node --test
```

单元测试使用内存中的合成数据，覆盖精度、分页、跨作品和楼层冲突、无确认上下文和错账号。另需在隔离浏览器内验证页面交互与故障分支，新版本应核实实际加载的构建摘要和浏览器适配层。

## License

[MIT](LICENSE)
