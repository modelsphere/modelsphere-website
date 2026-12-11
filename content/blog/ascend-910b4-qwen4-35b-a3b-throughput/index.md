---
id: ascend-910b4-qwen4-35b-a3b-throughput
title: 'ModelSphere 首发支持 Qwen4-35B-A3B 在昇腾 910B4 上优化 Agent 场景吞吐，获40.4%提升'
summary: 'ModelSphere 在双卡昇腾 910B4-1 上首发支持 Qwen4-35B-A3B W4A8 并完成二次调优。Agent 场景满足 BFCL V4 红线前提下，总吞吐提升 40.4%，首字延迟降至 2.47 秒。'
kind: internal
slug: ascend-910b4-qwen4-35b-a3b-throughput
publishedAt: '2026-12-09'
updatedAt: '2026-12-11T12:04:00+08:00'
author: '罗平益'
cover:
  src: cover.jpeg
  alt: '封面：ModelSphere 首发支持 Qwen4-35B-A3B 在昇腾 910B4 上优化 Agent 场景吞吐，获 40.4% 提升'
  width: 2720
  height: 1530
evidenceIds: []
categoryId: performance
tagIds:
  - ascend
  - vllm
  - benchmarks
---

> 通义千问团队发布 Qwen4 系列首个开放权重模型 `Qwen4-35B-A3B` 后，ModelSphere 第一时间在昇腾 910B4 上完成 W4A8 量化版本的双卡推理支持与性能调优。下文结合 Qwen4 的混合注意力与 Engram 架构特性，拆解 ModelSphere 在 vLLM-Ascend 官方示例基础上的三项二次调优，并给出 BFCL V4 200 题多并发实测结果与完整边界。

ModelSphere 现已在**单机 2 张昇腾 910B4-1** 上首发支持 `Qwen4-35B-A3B` 的 W4A8 量化版本（`Eco-Tech/Qwen4-35B-A3B-w4a8`），并基于 **vLLM-Ascend 官方 TP2 × DP1 单机部署示例**完成了二次调优。

在 BFCL V4 多轮长上下文测试（固定 200 题）中，在满足性能与质量达标红线的基础上，按基线与优化配置各自吞吐最高的达标测点对比昇腾社区官方配置：

- **2 卡实测总吞吐量提升 40.4%**（从 829,649 增至 1,164,756 token/分钟；8 卡归一化口径由 3,318,596 增至 4,659,026 token/分钟）
- **首 token 延迟中位数（TTFT）同步缩短约 168 毫秒**（从 2.64 秒降至 2.47 秒）

## 01 Qwen4-35B-A3B 架构亮点与昇腾双卡适配基础

通义千问团队于 2026 年 12 月 4 日发布了 Qwen4 系列首个开放权重模型 `Qwen4-35B-A3B`（参见 [Qwen4 发布记录](https://github.com/QwenLM/Qwen4#news) 与 [官方模型卡](https://huggingface.co/Qwen/Qwen4-35B-A3B)）。这款原生多模态混合专家（MoE）模型在结构设计上有多项面向长上下文与推理效率的取舍：

- **稀疏激活与轻量主干**：语言模型主体约 350 亿参数，每个 token 仅激活约 30 亿参数；同时配备约 200 亿参数的 N-gram 嵌入表与约 20 亿参数的多 token 预测（MTP）模块。
- **混合注意力支撑 1M 上下文**：原生支持 1,048,576 token 上下文窗口；在 40 层语言模型中，30 层采用 Gated DeltaNet 以固定大小的状态保存历史信息，另外 10 层 Qwen 稀疏注意力（QSA）保留 KV 缓存，有效降低长上下文场景的缓存开销（架构细节见 [vLLM 首发技术文章](https://vllm.ai/blog/2026-12-04-qwen4-35b-a3b#model-architecture)）。

本次实测采用面向昇腾部署的 `Eco-Tech/Qwen4-35B-A3B-w4a8` 量化权重，评测聚焦多轮文本工具调用场景。需要说明的是，截至发文时，[vLLM-Ascend 官方部署文档](https://docs.vllm.ai/projects/ascend/en/main/tutorials/models/Qwen4-35B-A3B.html) 将该模型标注为面向评估验证的首发实验性适配。

## 02 优化思路：基于官方双卡示例，三项参数协同释放吞吐

本次对照的两套配置均以 **vLLM-Ascend 官方 A2 单机双卡示例**为共同底座：采用同一份 W4A8 权重、TP2 × DP1、专家并行、前缀缓存与 `FULL_DECODE_ONLY` 解码图捕获；同时开启 MTP（每步提议 3 个候选 token 交主模型验证）以及 **Engram CPU 卸载**（将约 200 亿参数的 N-gram 嵌入表卸载到主机内存，为 NPU 显存腾出空间，机制参见 [vLLM 服务部署说明](https://vllm.ai/blog/2026-12-04-qwen4-35b-a3b#serving-qwen4-in-vllm)）。

在此基础上，ModelSphere 叠加了三项面向 Agent 长上下文高并发负载的二次调优，整体底座与调优层次如下图所示：

![fig1-qwen4-architecture-and-tuning.png](fig1-qwen4-architecture-and-tuning.png)

_图 1：Qwen4-35B-A3B 在 2 张昇腾 910B4-1 上的官方基础配置与 ModelSphere 三项二次调优示意。_

三项调整的具体作用如下：

1. **批处理预算扩大至 4 倍（`--max-num-batched-tokens`：4,096 → 16,384）**：Agent 多轮交互会持续拼接历史对话与工具返回，提高单轮可调度的 token 上限后，同轮批次能更充分地容纳长输入预填充与并发生成请求。
2. **微调显存预算（`--gpu-memory-utilization`：0.90 → 0.92）**：在 Engram CPU 卸载释放出设备显存的基础上，进一步提升引擎可用显存比例，为并发请求的 KV 缓存留出余量。
3. **启用新一代运行器（`VLLM_USE_V2_MODEL_RUNNER=1`）**：开启 vLLM-Ascend Model Runner V2，与批处理和显存参数协同生效。

本次吞吐收益来自这三项调整同时启用时的整套配置对比，按整套方案综合评估。

## 03 实测结果：在达标性能红线前提下，总吞吐提升 40.4%

当智能体处理业务工单时，往往需要连续经历“查询历史记录 → 读取工具返回详情 → 调用更新工具”的多轮推理，每轮都会把前序对话与工具输出拼接进上下文。为真实检验这一负载，本篇延续公开基准 [BFCL V4](https://gorilla.cs.berkeley.edu/leaderboard.html) 中的 `bfcl-v4-multi-turn-long-context-v1`（官方多轮长上下文类别固定 **200 题**；关于该基准的构造背景与选型考量，也可参阅上一篇昇腾 910B4 部署 GLM-5.3-Flash 实测）。

评测在 **2 张昇腾 910B4-1** 上进行，两套配置各扫描 4 个题目并发档位，先按四项红线筛选合格测点——**准确率 ≥ 59.50%、首 token 延迟中位数（TTFT p50）≤ 20 秒、单请求输出速度 ≥ 10 token/秒、请求可用率 ≥ 99.00%**，再分别取合格测点中实测总吞吐量最高的一点做对比：

![fig2-qwen4-bfcl-results.png](fig2-qwen4-bfcl-results.png)

_图 2：单机 2 张昇腾 910B4-1 上 Qwen4-35B-A3B W4A8 在各自最高吞吐达标测点（基线并发 21 vs 优化配置并发 19）下的实测吞吐、每小时通过题数、四项红线及多并发扫描边界。_

结合 8 组全量并发扫描数据与统计口径，以下四项边界需要放在一起看：

1. **多并发扫描下的红线筛选**  
   基线扫描了题目并发 8、21、35、48 四个档位：并发 35 与 48 的单请求输出速度分别降至 8.47 token/秒与 6.04 token/秒（低于 ≥ 10 token/秒红线），因此合格档位中并发 21 吞吐最高（829,649 token/分钟）。优化配置扫描了题目并发 8、13、19、24 四个档位，**4 档均满足全部红线**，其中并发 19 达到实测吞吐峰值（1,164,756 token/分钟）。
2. **吞吐、延迟与流畅度同步改善，准确率稳居门槛之上**  
   对比各自最高吞吐达标测点，优化配置的 2 卡实测总吞吐量提升 **40.4%**（829,649 → 1,164,756 token/分钟），每小时通过题数由 238 题增至 298 题（每小时多通过约 60 道题，按取整前速率计算提升 **25.4%**）；同时首 token 延迟中位数由 2,641.92 ms 缩短至 2,473.79 ms（约 -168 ms，远低于 ≤ 20 秒红线），单请求输出速度由 12.26 提至 12.51 token/秒（≥ 10 token/秒），请求可用率保持 100.00%（≥ 99.00%）。本轮准确率由 63.50% 变化为 61.50%（-2.00 个百分点），依然远高于 59.50% 的达标门槛。
3. **2 卡实测吞吐与 8 卡归一化口径**  
   实测总吞吐量按每分钟处理的输入与输出 token 总数统计；为方便跨 8 卡机型横向参考，图中同步给出 8 卡归一化总吞吐口径（2 卡实测 × 4 取整：基线 3,318,596 → 优化配置 4,659,026 token/分钟）。
4. **题目并发与每小时通过题数的计算方式**  
   并发按题目数计，单道多轮题内部会触发多次推理请求；每小时通过题数按答对题数与推理生成用时计算，评分时间单独统计。

## 04 在 ModelSphere 中查看 Qwen4 部署方案

想在昇腾 910B4 上快速复测或评估 `Qwen4-35B-A3B W4A8`，可直接从优化部署配置入手。评测配置通过 `--enable-auto-tool-choice` 开启自动工具选择，并配套 `--tool-call-parser qwen4` 与 `--reasoning-parser qwen4` 完成工具调用和推理内容解析：

👉 **浏览全部模型与部署配方**：[ModelSphere 模型目录](https://modelsphere.tech/models)

👉 **查看 Qwen4-35B-A3B W4A8 昇腾 910B4 配方与元数据**：[昇腾 910B4 优化配置（vllm-tp2-ascend-910b4-1-optimized.yaml）](https://modelsphere.tech/recipe?model=qwen4-35b-a3b-w4a8&id=vllm-tp2-ascend-910b4-1-optimized) · [模型性能元数据（metadata.yaml）](https://github.com/modelsphere/model-catalog/blob/master/models/qwen4-35b-a3b-w4a8/metadata.yaml)

如果你在昇腾 910B4 上部署 Qwen4 或在不同并发、长上下文负载下测到了新的结果，欢迎带上硬件环境、引擎版本与负载配置到 GitHub 提 Issue 交流。如果这篇首发实测对你有帮助，也欢迎顺手给 **ModelSphere 点个 Star ⭐**，一起完善昇腾等算力平台上的模型适配与性能优化实践。

👉 **代码、文档与交流入口**：[ModelSphere 主仓库](https://github.com/modelsphere/modelsphere)
