---
id: ascend-910b4-muse-glimmer-1-5-throughput
title: 'ModelSphere 在昇腾 910B4 上率先引入 Meta Muse-Glimmer-1.5，四卡 Agent 吞吐达 11.54 万 tok/分'
summary: 'ModelSphere 同步支持海内外前沿开源模型，在 4 卡昇腾 910B4-1 跑通 Meta Muse-Glimmer-1.5-30B（BF16 TP4）。BFCL V4 6 路吞吐 11.54 万 tok/分，100% 可用。'
kind: internal
slug: ascend-910b4-muse-glimmer-1-5-throughput
publishedAt: '2026-12-21'
updatedAt: '2026-12-21T17:53:33+08:00'
author: '罗平益'
cover:
  src: cover.webp
  alt: '封面：ModelSphere 在昇腾 910B4 上率先引入 Meta Muse-Glimmer-1.5，四卡 Agent 吞吐达 11.54 万 tok/分'
  width: 1344
  height: 756
evidenceIds: []
categoryId: performance
tagIds:
  - ascend
  - vllm
  - benchmarks
---

在国产算力推理生态的持续建设中，ModelSphere 既深入适配并调优 DeepSeek、Qwen、GLM 等国产开源大模型，也始终与国际开源生态保持接轨——第一时间跟进国际顶尖开源大模型在昇腾等国产算力上的推理落地，让企业能够在国产算力底座上按需选用海内外主流开源模型。

近期，Meta Superintelligence Labs 开源了主打 Agent 与编码能力的 [Muse-Glimmer-1.5-30B](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B)。ModelSphere 基于 vLLM-Ascend，**率先在 4 张昇腾 910B4-1 上打通了该模型的 BF16 文本推理与 Agent 工具调用全链路**（覆盖自动选择工具、解析调用参数、依据工具返回继续推理），同步开源可直接复测的四卡部署配方，并在 BFCL V4 真实多轮长上下文题集上完成了并发 4、6、8 三档摸底。在满足性能与质量红线的前提下：**题目并发 6 下，四卡实测总吞吐量达 115,392.56 token/分钟**（按四卡实测两倍折算的 TPM@8 为 **230,785.12**，未进行八卡实测），797 次请求可用率 **100%**

## 01 聚焦 Agent 与编码：Muse-Glimmer-1.5 核心亮点

在进入实测数据前，先看清 `Muse-Glimmer-1.5-30B` 为何一经开源就受到社区高度关注——这也是 ModelSphere 第一时间将其引入昇腾 910B4 适配的直接动因（横向评测来自第三方独立机构 Artificial Analysis 2026 年 12 月报告，架构参数来自 [Meta 官方模型卡](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B)）：

- **定位清晰、协议友好**：由 Meta Superintelligence Labs 于 2026 年 12 月以 **Apache 2.0** 协议开源，约 30B（29.6B）参数稠密架构，专为多步 Agent 工作流、复杂软件工程编码与高效私有化部署打造。

- **30B 跑出越级表现，40B 以下开放权重第一**：根据第三方独立评测机构 Artificial Analysis 的评测结果，`Muse-Glimmer-1.5-30B` 综合智能指数达到 **31 分**（相比前代 1.0 的 6 分实现跨越式提升），在 **40B 以下开放权重模型中排名第一**，领先同量级的 `Qwen4-35B-A3B`（24 分）**7 分**；其综合能力已超过部分万亿参数模型，在部分编程评测中更追平了参数量近百倍的超大旗舰模型，以轻量体量大幅降低了高质量编码与 Agent 模型的私有化部署门槛。

- **更精简的推理链与工具调用**：在不增加参数规模的前提下，模型能以更短的推理链和更精简的工具调用序列完成复杂编码与多步 Agent 任务，直接降低推理阶段的计算开销。

- **百万级（1M+）长上下文与轻量 KV 设计**：52 层解码器采用 `[Local, Local, Local, Global]` 交替的混合注意力（局部层滑动窗口 2,048，搭配门控注意力）以及 **16\:1 高比例分组查询注意力**（32 个 Q 头配 2 个 KV 头），有效压缩长上下文下的 KV 缓存占用，原生支持 1M+ token 上下文窗口。

- **原生多模态扩展能力**：集成约 1.8B 参数的 ViT-G/14 视觉感知编码器，原生支持文本、图像与视频输入（本篇实测先聚焦生产常用的文本推理与 Agent 工具调用链路）。

## 02 真实 Agent 实测：并发 6 吞吐达峰，并发 4 体验更优

在真实的 Agent 任务中——例如先查订单号、再查物流、最后依据返回结果决定是否发起售后——每一步都会带上完整对话历史与工具返回结果，同时考验服务的长输入处理速度和模型生成准确工具调用的能力。

本次评测选用 [BFCL V4](https://gorilla.cs.berkeley.edu/leaderboard.html) 官方多轮长上下文类别的固定 **50 道题**，在并发 4、6、8 三个档位上分别跑完整组题目。以并发 6 为例，平均每道题触发近 16 次推理请求（共 **797 次请求**），累计输入超过 **536 万 token**，四卡每分钟处理 110,628.44 个输入 token、生成 4,764.12 个输出 token。

结合四项达标红线——**准确率 ≥ 10%、首字延迟中位数 ≤ 20 秒、单请求输出速度 ≥ 10 token/秒、请求可用率 ≥ 99%**——三档并发的实测表现如下：

![fig1-muse-concurrency-comparison.png](fig1-muse-concurrency-comparison.png)

_图 1：4 张昇腾 910B4-1 上 Muse-Glimmer-1.5-30B 在题目并发 4、6、8 三档下的四卡实测总吞吐、TPM@8（按四卡两倍折算）及四项红线对比。_

可以看到，**并发 4 与并发 6 均满足全部红线**，选哪一档取决于业务优先级：

- **追求达标条件下的最高吞吐量 → 选并发 6**：四卡实测总吞吐达 115,392.56 token/分钟（TPM@8 230,785.12），相比并发 4 每分钟多处理约 6,900 个 token（+6.36%），首字延迟中位数 17.82 秒（≤ 20 秒），单请求输出速度 10.62 token/秒（≥ 10 token/秒），准确率 56%（28/50），可用率 100%。继续升至并发 8 后，总吞吐仅再微增 0.45%（115,908.21 token/分钟），首字延迟中位数却升至 24.86 秒、单请求输出速度降至 8.60 token/秒，两项均未达标。

- **追求交互体验 → 从并发 4 起测**：相比并发 6，首字延迟中位数缩短约 6.40 秒（降至 11.43 秒），单请求输出速度由 10.62 提高到 14.66 token/秒。并发 4 与并发 6 分别答对 27 道和 28 道题（54% vs 56%，仅差 1 题），由于 50 题样本量有限，准确率差异建议在更大题集上进一步复验。

## 03 四卡开箱配方：关键参数与适用边界

在确定基准配置前，团队对比了强制即时执行（Eager）、显式指定解码图捕获与由引擎自选执行方式，并测试了多组批处理预算与显存利用率组合，最终在吞吐最高的达标测点采用了以下四卡配置：

![fig2-muse-deployment-recipe.png](fig2-muse-deployment-recipe.png)

_图 2：Muse-Glimmer-1.5-30B 在 4 张昇腾 910B4-1 上的实测复测配置与适用边界。_

复测时有一项参数维度需要留意：**`--max-num-seqs 8`** 表示推理引擎每轮可调度的序列数上限，而并发 **`6`** 是评测端同时推进的题目数，两者属于不同维度。建议固定上述引擎参数，结合自身业务的工具调用数据分别验证并发 4 与并发 6，再依据首字延迟与任务通过率确定上线档位。

**适用边界说明**：当前配方与测评仅覆盖文本工具调用场景（50 道 BFCL V4 多轮长上下文题目，并发 4/6/8）；图文多模态输入能力以及更高并发区间（如 12、16）尚未验证，后续将持续补充。

## 04 立即复测，共建开放算力生态

`Muse-Glimmer-1.5-30B` 在昇腾 910B4-1 上的完整部署配方（包含上述引擎参数、启动命令与复测脚本）已正式收录在 ModelSphere 模型目录中，欢迎直接复用或提交更多昇腾机型的实测记录：

👉 **浏览全部模型与部署配方**：[ModelSphere 模型目录](https://modelsphere.tech/models)

👉 **获取 Muse-Glimmer-1.5-30B 昇腾 910B4 配方**：[Muse-Glimmer-1.5-30B 四卡基线配方（modelsphere.tech）](https://modelsphere.tech/recipe?model=muse-glimmer-1.5-30b&id=vllm-tp4-ascend-910b4-1-baseline)

无论你计划在国产算力上落地 DeepSeek、Qwen、GLM 等国产开源模型，还是同步引入 Meta `Muse-Glimmer-1.5-30B` 等国际前沿开源模型，都欢迎带上硬件型号、引擎版本和实测数据到 GitHub 提 Issue 或 PR 交流。如果这份实测起点对你有帮助，也欢迎顺手给 **ModelSphere 点个 Star ⭐**，一起完善开放兼容的异构算力模型生态。

👉 **代码、文档与交流入口**：[ModelSphere 主仓库](https://github.com/modelsphere/modelsphere)
