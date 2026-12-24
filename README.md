# FIBA 2026 现场执裁助手

基于手机摄像头与 **FIBA《Official Basketball Rules 2026》v1.1**（2026-10-01 生效）的移动端 PWA 执裁辅助工具。纯前端实现，无需后端，媒体与记录保存在本机浏览器。

## 核心功能

| 模块        | 说明                                                                                   |
| --------- | ------------------------------------------------------------------------------------ |
| 📷 镜头取证   | 后置/前置摄像头、手电筒、参考线（三分线 / 限制区 / 中线 / 全场，可缩放校准）、抓拍水印、录像片段、导入本地图片/视频                      |
| ✏️ 标注与慢放  | 圆圈 / 箭头 / 画笔标注、0.1×–1× 慢放回放、抓拍与录像下载                                                  |
| ⚖️ 判罚决策树  | 14 组按现场观察逐步选择的决策树，输出条款、罚则、进攻钟设置与 2026 变化提示，可一键记入日志                                   |
| 📊 比赛控制台  | 记分、节次、比赛钟、24/14 秒进攻钟、8/5/3 秒辅助计时、全队犯规与罚球状态、暂停、队员犯规登记（5 犯 / 2×C1 / 2×FL / C1+FL 驱逐预警） |
| 📖 规则速查   | 2026 v1.1 核心条款中文摘要、2026 新规速览、官方 PDF 链接                                               |
| 🎞️ 回放与日志 | IRS 核查清单、时间线事件日志、JSON 报告导出                                                           |

## FIBA 2026 主要变化

- 违体犯规（U）取消，拆分为 **阻断犯规 DI（Art. 37）** 与 **恶意犯规 FL（Art. 38）**；罚则相同（2 罚 + 前场掷球入界线 / 14 秒），仅 FL 计入取消比赛资格累计。
- 技术犯规分级 **C1（计入驱逐）/ C2（不计入驱逐）**（Art. 36）。
- 投篮动作重定义（Art. 15.1.2–15.1.8）：前场条件、肩膀与球上移为起点、封堵 rip-through。
- 即时回放扩容（Appendix F.3.2 / F.3.3 / F.4）：犯规后干扰球全场任意时刻可回看；末 2 分钟发球时球是否离手可回看。
- 末罚不中比赛钟启动时机、装备与场地标线调整。

官方文件：

- [Official Basketball Rules 2026 v1.1 (PDF)](https://assets.fiba.basketball/image/upload/documents-corporate-fiba-official-rules-2026-v1-1.pdf)
- [Official Interpretations 2026 v1.0 (PDF)](https://assets.fiba.basketball/image/upload/documents-corporate-fiba-official-rules-2026-interpretations-v1-0.pdf)
- [FIBA 2026 规则更新公告](https://about.fiba.basketball/en/news/fiba-official-basketball-rules-2026-to-take-effect-october-1)

## 本地运行与手机安装

摄像头调用要求 **HTTPS 或 localhost**。

```bash
# 任意静态服务器，例如
python -m http.server 8080
# 或
npx serve .
```

手机与电脑在同一局域网时，用 `https://` 访问（如启用 GitHub Pages 后直接用 Pages 地址），浏览器菜单选择「添加到主屏幕」即可作为离线 PWA 使用。

## 视觉辅助分析（可选）

设置中可填入 OpenAI 兼容的多模态视觉 API 地址与密钥，对抓拍帧发起辅助观察请求。应用**不内置自动 AI 判罚**，也不上传任何数据；所有结论由裁判依据 FIBA 规则确认。

## 免责声明

本应用的规则内容为现场执裁辅助摘要，正式比赛以 FIBA 官方英文规则原文及赛事规程为准。

## 目录结构

```
├── index.html
├── manifest.webmanifest
├── sw.js
├── css/app.css
├── icons/
└── js/
    ├── app.js
    ├── camera.js
    ├── data/{rules.js, decisions.js}
    └── lib/{db.js, utils.js}
```
