# 每日知识卡片（云端自动推送）

不用开电脑、不用 AI 接口 key。仓库里预先放好一批知识卡片，GitHub Actions 每天北京时间 08:30 从卡片池取一张，推送到微信（PushPlus），并把历史记录在 `knowledge/README.md`。

为了降低 GitHub 定时任务漏跑的影响，工作流配置了多个触发时间：北京时间 07:45、08:00、08:15、08:30 会触发，08:30 前启动的任务会等到 08:30 再推送；09:30 还有一次兜底补发。当天已推送过会自动跳过，不会重复。每个任务开始前会先同步默认分支最新状态，避免排队期间已经推送过仍重复发送。

## 文件结构

```
.github/workflows/daily-card.yml   # 每天 08:30 的定时推送
scripts/daily-push.mjs             # 选卡片 → 推送 → 记录历史 → 移出卡片池
scripts/wechat-push.mjs            # 把卡片渲染成 HTML 并通过 PushPlus 推送
knowledge/README.md                # 已推送日期、领域、概念（自动维护）
knowledge/cards/YYYY-MM-DD.md      # 已推送的卡片
knowledge/pool/                    # 预制卡片池（按文件名顺序取用）
```

## 一次性配置

1. 在 GitHub 新建一个仓库（建议 **Public**，也可以用 Private）。
2. 把本目录 `cloud-knowledge` 里的**全部内容**（包括隐藏的 `.github` 文件夹）推送到仓库的 `main` 分支。
   - 用 Git：
     ```bash
     git init
     git add .
     git commit -m "init daily knowledge cards"
     git branch -M main
     git remote add origin https://github.com/<你的用户名>/<仓库名>.git
     git push -u origin main
     ```
   - 或在 GitHub Desktop 里把这个目录发布成新仓库。
3. 打开仓库的 **Settings → Secrets and variables → Actions → New repository secret**：
   - Name：`PUSHPLUS_TOKEN`
   - Secret：你本机 `D:\my file\日志\.local\pushplus-token` 里的那串 token（不要提交到仓库或发给别人）。
   - 本方案**不需要**任何 AI 接口 key。
4. 打开仓库的 **Actions** 页面，确认工作流可用。
   - 可在 Actions 里手动点 **Run workflow** 测试（如果当天还没有卡片，会真的消耗一张并推送到微信；如果当天已经推送过则会跳过）。
   - GitHub 的定时任务可能有几分钟延迟；仓库 60 天无提交时 GitHub 可能暂停定时任务，本仓库每天提交一次所以一般不会停。
5. 在电脑上运行本地 0:00 任务前，先给本地配置云端仓库地址（让我配置 `tools/pull-cloud-knowledge.mjs`，把当天已推送的卡片拉回 `D:\my file\日志\knowledge\cards\`），然后关闭本机原来的 08:30 定时任务。

## 卡片池

- `knowledge/pool/` 中每个 `.md` 文件是一张待推送卡片，标题里的 `{{DATE}}` 会在推送当天替换成日期。
- 每天按文件名顺序取第一张（`001-...`、`002-...`）；推送成功后该文件会被删除并写入 `knowledge/cards/YYYY-MM-DD.md`。如果推送失败，卡片不会被消耗。
- 现在预置了 30 张（约一个月）。用完后继续补 `031-...`、`032-...` 等即可；本地让 DSH 继续生成会保持一致风格。
- 同一天重复运行不会重复推送，也不会多消耗卡片。
- 卡片内容格式与本地 `prompts/daily-knowledge-card.md` 一致。

## 修改推送时间

编辑 `.github/workflows/daily-card.yml` 里的 `cron`。GitHub 使用 UTC，例如北京时间 08:30 = `30 0 * * *`，北京时间 09:00 = `0 1 * * *`。

同时注意 `Push today's card` 步骤里的 `--wait-until 08:30`：它决定提前触发的任务等到几点再推送，修改目标时间时要一起改。若改到更早的时间，记得把提前触发的 cron 也相应前移，并保留一个兜底时间。

## 可靠性说明

GitHub Actions 的 `schedule` 本身可能延迟或偶尔漏跑，无法做到 100% 保证。当前的多时间触发 + 等待 + 09:30 兜底是为了降低风险；如果某天全部定时触发都失败，可以到 Actions 页面手动点 **Run workflow** 补发。

## 注意

- `knowledge/README.md` 是已推送记录，推送脚本会自动在表格中追加日期、领域、概念；不要手工删掉表头。
- token 泄露会导致别人冒用你的 PushPlus 账号发消息。若怀疑泄露，在 PushPlus 网站更换 token 并更新 GitHub Secret。
- 卡片内容为通用知识，已按“专业概念 + 通俗解释 + 具体例子 + 2 组问答”生成；不包含个人数据。
