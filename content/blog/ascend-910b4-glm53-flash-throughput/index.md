---
id: ascend-910b4-glm53-flash-throughput
title: '昇腾 910B4 部署 GLM-5.3-Flash：ModelSphere 优化 Agent 场景吞吐，对比官方配置提升 17.0%'
summary: '面向智能体多轮工具调用与长上下文推理场景，ModelSphere 在单机 8 张昇腾 910B4 上对 GLM-5.3-Flash W8A8 完成了三项编译优化与实测验证。本文结合 BFCL V4 公开基准，拆解这三项编译优化如何降低算子执行开销，并呈现完整达标门槛与实测边界。'
kind: internal
slug: ascend-910b4-glm53-flash-throughput
publishedAt: '2026-12-04'
updatedAt: '2026-12-03T18:35:00+08:00'
author: '罗平益'
cover:
  src: cover.png
  alt: '封面：昇腾 910B4 部署 GLM-5.3-Flash，ModelSphere 优化 Agent 场景吞吐提升 17.0%'
  width: 1920
  height: 1080
evidenceIds: []
categoryId: performance
tagIds:
  - ascend
  - vllm
  - benchmarks
---

> 面向智能体多轮工具调用与长上下文推理场景，ModelSphere 在单机 8 张昇腾 910B4 上对 GLM-5.3-Flash W8A8 完成了三项编译优化与实测验证。下文结合 BFCL V4 公开基准，拆解这三项编译优化如何降低算子执行开销，并呈现完整达标门槛与实测边界。

当大模型进入智能体（Agent）业务场景，单次任务往往需要经历多轮“选择工具 → 读取返回结果 → 决定下一步动作”的连续推理。例如处理一张业务工单，模型可能需要先查询历史记录，再结合返回内容更新工单状态。每一轮都会触发新的推理请求，并把先前的对话与工具输出持续拼接到上下文中；多任务并发时，这些长上下文请求会共同竞争同一套算力资源。

因此，在守住工具调用准确率、首字响应和输出流畅度门槛的前提下提升推理吞吐量，就能让相同的硬件在单位时间内支撑更多智能体任务。

围绕这一需求，ModelSphere 在**单机 8 张昇腾 910B4** 上使用 vLLM-Ascend 部署 `Eco-Tech/GLM-5.3-Flash-w8a8`，并以 BFCL V4 多轮长上下文题集开展对照实测。叠加启用 `Npugraph_ex`、`Static Kernel` 与 `Super Kernel` 三项昇腾编译优化后，在满足性能达标门槛的基础上，对比于昇腾社区官方配置，**实测总吞吐量提升 17.0%**（从 38,580 增至 45,121 token/分钟）

## **01 为什么用 BFCL V4 多轮长上下文题集检验优化效果？**

固定长度的合成文本压测主要反映纯吞吐；为了同时检验多轮长上下文下的工具调用正确性，本次评测选用了公开基准 BFCL（Berkeley Function Calling Leaderboard）中的 `bfcl-v4-multi-turn-long-context-v1`——从官方多轮长上下文类别中选取的固定 50 道题。该题集由研究团队构造并人工核验，在模拟工具环境中注入大量文件或预订记录，用来还原智能体在长上下文中提取信息并连续调用工具的真实过程（参见 [BFCL 论文](https://openreview.net/pdf?id=2GmDdhBdDk) 与 [官方数据集说明](https://huggingface.co/datasets/gorilla-llm/Berkeley-Function-Calling-Leaderboard/blob/main/README.md#bfcl-v3)）。

选择这套题集主要基于三点考量：

1. **条件固定，便于基线对照**：统一题目与评分规则，使基线配置与优化配置可以在同一任务集下直接对比。
2. **同时检验吞吐与正确性**：多轮交互会不断将前序对话和工具返回带入后续请求，既考验长输入推理性能，也检验模型能否准确完成整道多轮任务。
3. **衡量单位时间的有效产出**：将准确率门槛与每小时通过题数结合起来，能直观反映吞吐提升是否转化为单位时间内更多正确完成的智能体任务（评测方法见 [BFCL 多轮评测说明](https://gorilla.cs.berkeley.edu/blogs/13_bfcl_v3_multi_turn.html)）。

## **02 优化思路：叠加三项昇腾编译优化，压低算子执行开销**

大模型一次前向推理包含大量算子调用。除了算子本身的计算耗时，频繁的算子启动、调度等待以及中间结果处理同样会消耗可观的执行时间。

本次优化方案在 vLLM-Ascend 中组合启用了三项昇腾编译特性，由浅入深协同降低非计算开销，整体依赖与作用层次如下图所示：

![三项编译优化的作用阶段与依赖关系](fig1-compilation-optimizations.png)

_图 1：Npugraph_ex、Static Kernel 与 Super Kernel 的作用阶段与启用依赖关系。三者配合 ACLGraph 捕获与回放叠加生效。_

三项特性的具体作用机制与使用代价如下：

- **Npugraph_ex（编译期 FX 计算图优化）**  
  这是一层运行在编译期的 FX 计算图优化组件，与运行时的 ACLGraph 配合工作：先由 Npugraph_ex 在编译阶段优化模型计算图，再由 ACLGraph 对优化后的图进行捕获与回放。它的主要收益来自源码层面的多算子融合（例如将 `add` 与 `rms_norm` 融合为 `npu_add_rms_norm`），从而减少算子启动次数。在支持该特性的硬件上，当图模式设为 `FULL` 或 `FULL_DECODE_ONLY` 时，`Npugraph_ex` 默认开启。
- **Static Kernel（固定形状算子预编译）**  
  这是一项需要手动开启的可选特性，在编译期针对固定计算形状预先编译好算子二进制，以降低形状固定或变化较小的网络在运行时的调度开销。开启后，服务在启动阶段的图捕获过程中会触发一次编译，视算子数量与模型复杂度不同，启动耗时可能增加数分钟到数十分钟；编译完成后，后续推理请求即可直接复用预编译结果，无额外运行时损耗。
- **Super Kernel（二进制级子图融合）**  
  与前两项在图与源码层的优化不同，Super Kernel 直接作用于已编译好的 kernel 二进制：在 ACLGraph 捕获阶段识别符合条件的连续子图，把其中的多个子 kernel 合并为一个更大的 kernel，并按计算图依赖插入必要的同步操作，进一步减少任务调度等待、启动开销及单个算子的头部开销。  
  从启用依赖看，**Super Kernel 依赖 Static Kernel 与 Npugraph_ex 同时开启（依赖顺序：Super Kernel → Static Kernel → Npugraph_ex）**；由于 Static Kernel 默认关闭，Super Kernel 在默认配置下同样处于关闭状态。二进制融合覆盖支持该特性的连续子图，遇到不支持的算子时融合范围会在此中断，因此实际融合程度与加速幅度取决于具体模型结构与算子排列顺序。

三项特性的完整配置说明可参阅 [vLLM-Ascend 图模式文档](https://docs.vllm.ai/projects/ascend/en/v0.30.0/user_guide/feature_guide/graph_mode.html)。

## **03 实测结果：** 在达标性能红线前提下，总吞吐提升 17.0%

在单机 8 张昇腾 910B4 上，基于数据集 `bfcl-v4-multi-turn-long-context-v1`（固定 50 题），可以满足性能门槛（首 token 延迟 < 20 秒，出字速度 > 10 token/秒）的基线和最优配置均为 2。基线配置与三项编译优化配置的完整性能结果对比如下：

![并发 2 实测性能对比](fig2-benchmark-results.png)

_图 2：单机 8 卡昇腾 910B4 在并发 2 达标测点下的总吞吐量、每小时通过题数及四项门槛对比。_

解读这组数据时，有四项口径与边界需要放在一起看：

1. **为什么提升结论限定在并发 2？**  
   在并发 2 下，基线与优化配置的准确率、首 token 延迟中位数（要求 < 20 秒）、单请求输出速度（要求 > 10 tokens/秒）与请求可用率四项指标均满足门槛。当并发继续提高到 4、6、8 时，两套配置的单请求输出速度均低于 10 token/秒，未达到流畅度门槛，因此上述收益对应并发 2 这一达标测点。
2. **总吞吐量与每小时通过题数的关系**  
   总吞吐量按每分钟处理的输入与输出 token 总数统计；由于两套配置均使用单机 8 卡，8 卡归一化总吞吐量与实测总吞吐量一致，从 38,580 提升至 45,121 token/分钟（+17.0%）。每小时通过题数不含评分耗时，受推理处理速率与该轮题集通过率共同影响——在吞吐提升 17.0%、本轮准确率稳定在门槛之上（基线 48.00%、优化 54.00%）的综合作用下，每小时通过题数由 19 题增至 25 题（+31.6%）。
3. **收益按整套优化组合评估**  
   本次实测对比的是三项编译优化叠加配置与基线的整体表现；由于三者在图优化与内核融合链路中存在先后依赖，实际收益按整套配置评估，不单独拆分为其中某一项的独立贡献。
4. **启动耗时与吞吐的取舍**  
   启用 Static Kernel 后，首次启动图捕获阶段会增加数分钟至数十分钟的预编译时间；编译完成后不再影响后续请求的处理速度，规划服务上线窗口时需将这部分一次性编译时间纳入考虑。

## **04 在 ModelSphere 中查看方案与开始使用**

本次 GLM-5.3-Flash 在昇腾 910B4 上的部署配置与性能元数据已收录在 ModelSphere 模型目录中。你可以直接浏览模型目录找到对应硬件的部署配方，或查看模型元数据了解不同负载下的实测记录：

👉 **浏览全部模型与部署配方**：[ModelSphere 模型目录](https://modelsphere.tech/models)

👉 **查看 GLM-5.3-Flash 配置与性能元数据**：[GLM-5.3-Flash 配方目录](https://modelsphere.tech/recipe?model=glm-5.3-flash-w8a8&id=vllm-tp8-ascend-910b4-1-optimized) · [模型性能元数据（metadata.yaml）](https://github.com/modelsphere/model-catalog/blob/master/models/glm-5.3-flash-w8a8/metadata.yaml)

如果你在昇腾 910B4 上部署 GLM-5.3-Flash 或尝试 vLLM-Ascend 图模式与内核融合优化时有实测发现，欢迎到 GitHub 提 Issue 交流，附上硬件环境、引擎版本与负载配置，方便大家一起复现与优化。

如果这篇实测实践对你有帮助，也欢迎顺手给 **ModelSphere 点个 Star ⭐**，一起完善昇腾等算力平台上的模型适配与性能优化方案。

👉 **代码、文档与交流入口**：[ModelSphere 主仓库](https://github.com/modelsphere/modelsphere) · [模型配方仓库](https://github.com/modelsphere/model-catalog)
