---
id: breaking-chip-boundaries-modelsphere-0-2-0
title: '打破芯片边界：ModelSphere 0.2.0 异构推理架构深度解析'
summary: 'ModelSphere 0.2.0 异构部署将多种芯片聚合成单一模型服务。本文先演示三步上手异构部署，再拆解背后的架构设计：配置自动同步、Wasm 选路、SLO 扩缩容与统一认证。'
kind: internal
slug: breaking-chip-boundaries-modelsphere-0-2-0
publishedAt: '2026-12-28'
updatedAt: '2026-12-29T15:30:00+08:00'
cover:
  src: cover.png
  alt: '封面：打破芯片边界：ModelSphere 0.2.0 异构推理架构深度解析'
  width: 1920
  height: 1080
evidenceIds: []
categoryId: architecture
tagIds:
  - kubernetes
  - vllm
  - sglang
  - ascend
---

很多团队的算力都是分批采购的：早期买了 H100，后来补充了 RTX 6000D，接着又引入了昇腾 910B。过去常见做法是每种卡单独部署一套推理服务、各用一个地址。运行久了就会有两个典型痛点：一边在排队限流，另一边却在空转闲置；每增减或替换一批卡，还得通知所有上层调用方同步修改配置。

**ModelSphere 在0.2.0版本中** 正式引入异构部署能力：**同一个模型可以同时跑在多种芯片上，对外只暴露一个模型名、一个统一地址。**

本文先通过一个跨芯片实例演示如何快速上手，再完整拆解背后的工程设计：配置如何自动下发，流量如何分级分流与故障切换，副本数与权重如何按 SLO 联动伸缩，以及如何做到密钥与新硬件接入的彻底解耦。

## 01 真实效果与三步上手：多芯片合成一个模型

先看一个线上实际运行的案例：将 `Qwen3-8B` 同时部署在**昇腾 910B3** 与 **RTX 3090** 上。这两类加速卡不仅来自不同厂商，所在服务器的 CPU 架构也完全不同（分别为 ARM 与 x86），但对外已聚合为同一个名为 `qwen3-8b-mix` 的模型服务：

| 硬件              | 运行状态 | 流量份额 |
| ----------------- | -------- | -------- |
| 昇腾 910B3（ARM） | 就绪     | 50%      |
| RTX 3090（x86）   | 就绪     | 50%      |

调用方只需像请求普通单卡模型一样填写 `qwen3-8b-mix`，底层由 ModelSphere 自动接管统一认证、流量分配与弹性伸缩，直接带来四项工程收益：

- **存量算力全面复用**：不同厂商、不同代际的加速卡共同承接同一模型的流量，减少单类卡空转。

- **硬件变更调用方无感**：新增或下线某种硬件时，对外模型名与访问地址保持不变。

- **单类硬件故障自动兜底**：某类加速卡掉线后，其流量会自动重新分配给其余健康硬件，服务持续在线。

- **按硬件独立管理副本**：各类卡各自设定副本上下限、互不干扰；NVIDIA 各型号卡还可按延迟目标自动扩缩容。

![fig1-unified-api-architecture.png](fig1-unified-api-architecture.png)

_图 1：ModelSphere 异构统一入口示意——调用方仅面对单一模型名与地址，底层可按需聚合 H100、RTX 6000D、昇腾 910B 等多类异构芯片。_

### 在控制台三步拉起异构服务

借助 ModelSphere 0.2.0 全新的 Console 创建向导，三步即可完成异构服务部署：

**第一步：选模型与硬件**：在「模型服务」中新建服务，选定目标模型并勾选所需的多类硬件，为每种硬件挑选一份对应配方（配方定义该模型在特定芯片上的引擎、镜像、卡数与启动参数）。以 `Qwen3-8B` 为例，同时勾选 `Ascend-910B3`（`vllm-tp1-910b`）与 `NVIDIA-GeForce-RTX-3090`（`vllm-tp1-3090`）。

![785.PNG](785.PNG)

_图 2：第一步选定模型、勾选多种目标硬件，并为每类硬件匹配对应部署配方。_

**第二步：配置副本与 SLO**：分别为各类硬件设定固定副本或自动扩缩容范围以及延迟目标。例如为 `RTX 3090` 开启自动扩缩容（副本范围 1–4 卡），并设置**首字延迟（TTFT）** 目标为 `20,000 ms`、输出 Token 间隔目标为 `50 ms`（对应每秒 20 token）。

![786.PNG](786.PNG)

_图 3：第二步为各类硬件独立设置固定副本或动态扩缩区间，以及首字延迟与输出间隔 SLO 目标。_

**第三步：预览并一次创建**：核对系统自动生成的推理服务清单（两种硬件各对应一个独立推理服务），确认无误后一键下发。

![fig4-console-step3-review.png](fig4-console-step3-review.png)

_图 4：第三步预览最终生成的两套推理服务配置及卡数范围，确认后统一创建。_

系统会为每种硬件分别拉起推理服务，全部就绪后自动合成为同一个对外模型。随后通过标准 OpenAI 兼容接口即可调用：

```bash
curl https://<网关地址>/v1/chat/completions \
  -H 'Authorization: Bearer <你的 key>' \
  -H 'Content-Type: application/json' \
  -d '{"model":"qwen3-8b-mix","messages":[{"role":"user","content":"你好"}]}'
```

在运行态详情页可以看到，`qwen3-8b-mix` 背后由昇腾 910B3 与 RTX 3090 两个健康成员共同承载，实际权重按万分制各占 `5,000`（即 50% / 50%）：

![790.PNG](790.PNG)

_图 5：运行中的 **`qwen3-8b-mix`** 服务详情，两种异构硬件同处优先级 0，各自承担 5,000（50%）的实际流量权重。_

> 提示：从 ModelSphere 0.1.0 升级至 0.2.0 的用户，请先查阅 [升级说明（upgrading.md）](https://github.com/modelsphere/modelsphere/blob/v0.2.0/docs/upgrading.md) 完成前置步骤。

## 02 架构取舍：各自独立运行，只在入口合并

实现异构推理通常有两条技术路线：一是让单个推理实例横跨多种芯片协同计算；二是让每个推理实例只运行在同一种芯片上，再在统一入口处合成为一个模型服务。

ModelSphere 选择了后者，核心原因在于**同一模型在不同芯片上的最优运行方式差异极大**。以 `GLM-5.3-Flash` 为例，三种硬件对应的实测配方连推理引擎都不相同：

| 硬件规格       | 推理引擎    | 部分关键配置                         |
| -------------- | ----------- | ------------------------------------ |
| 8 × H100       | SGLang      | Prefill 分块 32,768，显存占比 0.85   |
| 8 × B300       | SGLang      | FP8 格式 KV Cache，DeepGEMM MoE 后端 |
| 8 × 昇腾 910B4 | vLLM-Ascend | W8A8 量化权重，CANN 镜像             |

如果强行拉齐成一套统一配置，反而会牺牲各类芯片的性能上限。让每种硬件沿用各自最成熟的引擎、量化格式与启动参数，仅在入口层统一合并，既能充分释放单类硬件算力，也大幅降低了后续接入新芯片的门槛。

### 总体架构：先选硬件，再选副本

围绕这一设计取舍，ModelSphere 0.2.0 将**硬件选择**与**副本选择**彻底解耦为三层数据面，每层只专注解决一个问题：

![fig6-heterogeneous-data-plane.png](fig6-heterogeneous-data-plane.png)

_图 6：数据面“先选硬件、再选副本”两级路由架构，以及 **`ModelFleet`** 下 Console、decision-gen 与 autoconfig 的字段分工。_

- **第一层 · Higress 统一网关（决定用哪种硬件）**：从请求体提取模型名，完成认证与用量统计，再按权重选定一个硬件成员。它是数据面中唯一感知“单一模型对应多种硬件”的组件。

- **第二层 · OpenResty 与 CART（决定用哪个副本）**：OpenResty 负责健康检查与并发控制；CART 负责缓存感知路由，通过基数树记录每段前缀最近发往的副本，将新请求优先路由至前缀命中最长且负载合理的副本。

- **第三层 · 推理引擎（完成实际计算）**：每种硬件独立运行各自的推理引擎、容器镜像与调优参数。

把两级选路拆开非常关键：前缀缓存（Prefix Cache）只在同构硬件内部才有复用意义，因此缓存感知放在第二层；跨硬件之间只需按比例分流，因此第一层保持轻量，仅依据权重与健康状态决策。

在控制面，ModelSphere 引入两种 Kubernetes 自定义资源描述拓扑关系：`ModelRoute` 对应单类硬件上的一组同构副本，`ModelFleet` 将多个 `ModelRoute` 聚合为一个对外模型服务。完整的控制面与数据面协作关系如下：

![fig7-control-and-data-plane.png](fig7-control-and-data-plane.png)

_图 7：控制面（上半部分）与数据面（下半部分）完整协作架构——控制面只负责声明与配置下发，不介入推理数据链路；控制面短暂不可用时，网关仍可按已下发配置持续服务。_

### `ModelFleet`：一个对象，三方通过 Server-Side Apply 协作

`ModelFleet` 将模型名、访问授权、异构成员与流量策略统一声明在一个资源对象中：

```yaml
apiVersion: routing.modelsphere.dev/v1alpha1
kind: ModelFleet
metadata:
  name: qwen3-8b
  namespace: llm-route
spec:
  modelName: qwen3-8b # 调用方使用的模型名
  gateway:
    authConsumers: [tenant-a] # 允许调用的租户列表
  members: # 每种硬件对应一个成员
    - name: h100
      hardware: { vendor: nvidia, model: H100, replicas: 2 }
      backend:
        { modelRouteRef: qwen3-8b-h100, serviceRef: llm-route/qwen3-8b-h100 }
    - name: ascend
      hardware: { vendor: huawei, model: 910B3, replicas: 1 }
      backend:
        {
          modelRouteRef: qwen3-8b-ascend,
          serviceRef: llm-route/qwen3-8b-ascend,
        }
    - name: rtx3090
      hardware: { vendor: nvidia, model: RTX3090, replicas: 1 }
      backend:
        { modelRouteRef: qwen3-8b-3090, serviceRef: llm-route/qwen3-8b-3090 }
  trafficPolicy: # 期望流量分配比例
    members:
      - { name: h100, weight: 60 }
      - { name: ascend, weight: 20 }
      - { name: rtx3090, weight: 20 }
```

这个对象同时由三个组件协作维护、各管其属：**Console** 写入成员列表与网关设置，策略组件 **decision-gen** 写入 `trafficPolicy`，控制器 **autoconfig** 回写实际运行状态 `status`。三方通过 Kubernetes 的 **Server-Side Apply** 声明各自的字段所有权，确保控制台增删成员时不会覆盖刚算好的流量权重。

## 03 配置自动化与请求链路：从声明到 Wasm 选路

生产环境中，推理 Pod 会随着扩缩容、重启和滚动更新频繁变化，而 Higress 网关、OpenResty、CART 和监控采集各自都需要最新的后端列表。ModelSphere 通过控制器 **`autoconfig`** 分两级完成配置自动同步。

### 第一级：`ModelRoute` 跟踪同构副本变化

```yaml
kind: ModelRoute
spec:
  discovery: { service: qwen3-8b-h100 } # 从 Kubernetes Service 发现后端
  cart:
    service: cart-qwen3-8b-h100
    outputConfigMap: llm-route/cart-qwen3-8b-h100-config
  nginx:
    route: qwen3-8b-h100 # 对应路径 /qwen3-8b-h100/
    outputConfigMap: llm-route/openresty-conf
    peers: # 数值越大优先级越高
      - { use: cart, priority: 3, maxConcurrencyFromBackend: true }
      - { use: backend, priority: 2, maxConcurrency: 100 }
      - { use: backend-svc, priority: 1 }
```

`autoconfig` 监听 Service 的 `EndpointSlice`，仅采集已就绪端点并自动排除正在排空的实例，随后生成 OpenResty 路由、CART worker 列表与监控采集配置写入 ConfigMap，由 sidecar 发送 `SIGHUP` 实现平滑重载，**不会中断正在进行的流式请求**。其中三项细节直接保障了高可用：

- **并发上限随副本自动放大**：开启 `maxConcurrencyFromBackend` 后，CART 层的并发上限自动按“单副本并发 × 副本数”计算，扩容即生效。

- **三级路由兜底**：正常优先经由 CART 享受前缀缓存亲和；CART 异常时降级直连推理 Pod；极端情况下若 `autoconfig` 故障且 Pod 地址过期，自动兜底至 Service 的 ClusterIP，确保服务不断流。

- **空结果不覆盖旧配置**：服务发现结果为空时保留上一份有效配置并将状态标为未就绪，避免瞬时抖动清空整条路由。

（注：Kubernetes ConfigMap 同步至 Pod 最长约 1 分钟，窗口期内如有副本消失，由 OpenResty 健康检查先行摘除。）

### 第二级：`ModelFleet` 生成网关规则与 Wasm 插件链

`autoconfig` 同时监听各 `ModelRoute` 的状态变化，将每个 `ModelFleet` 翻译为一条 Ingress 与一组网关插件规则：

| 网关对象          | 写入内容                             | 缺失的影响         |
| ----------------- | ------------------------------------ | ------------------ |
| Ingress           | 按模型名请求头匹配并转发至 OpenResty | 模型无法访问       |
| key-auth          | 允许访问的调用方名单                 | 路由暴露无认证     |
| ai-proxy          | 网关访问 OpenResty 的内部密钥        | 上游返回 401       |
| ai-backend-router | 各硬件成员的路径、层级与权重         | 无法执行异构分流   |
| ai-statistics     | 需采集的用量统计字段                 | 缺少用量数据       |
| ai-stream-guard   | 流式复读检测参数                     | 陷入复读时无法截断 |

为了消除安全空窗期，写入顺序被严格锁定：**先写完所有插件规则，最后再创建 Ingress**（删除时顺序相反，先撤 Ingress 再清规则），避免中途失败留下未受保护的公开路由。同时，由于 Higress 插件规则列表是一个整体结构，`autoconfig` 采用“读取 → 仅更新自身认领的 Ingress 条目 → 内容有变更才写回”的机制，减少对全量网关实例的无谓配置推送。

在请求进入数据面后，网关由 **7 个 Wasm 插件**按优先级从高到低依次处理（其中 `model-binding`、`ai-backend-router`、`ai-stream-guard` 为 ModelSphere 自研，其余来自 Higress 社区），并按职责区分失败策略——认证与选路类失败直接拒绝，统计与复读防护类失败默认放行以保护主链路：

| 插件（优先级）          | 核心职责                                    | 插件加载失败时 |
| ----------------------- | ------------------------------------------- | -------------- |
| model-router（900）     | 提取请求体 `model` 字段写入请求头供路由匹配 | 放行           |
| key-auth（310）         | 校验调用方密钥与访问权限                    | 拒绝           |
| model-binding（300）    | 将调用方自定义模型别名解析为实际模型        | 拒绝           |
| ai-statistics（200）    | 按路由、模型、调用方记录 Token 用量         | 放行           |
| ai-proxy（100）         | 替换为上游内部密钥，统一模型名              | 放行           |
| ai-backend-router（90） | 选定目标硬件成员并改写请求路径              | 拒绝           |
| ai-stream-guard（50）   | 截断陷入重复循环的流式输出                  | 放行           |

选定硬件后，`ai-backend-router` 无需新建上游集群——所有硬件共用同一个 OpenResty 上游地址，仅通过**改写路径前缀**区分目标硬件：

```text
/v1/chat/completions  →  /qwen3-8b-ascend/v1/chat/completions
```

因此增减一种芯片，在网关侧只是决策表里增删一行配置。上述 `ModelFleet` 生成的决策表结构如下：

```json
{
  "models": {
    "qwen3-8b": {
      "default": "h100",
      "backends": [
        {
          "id": "ascend",
          "target": { "path": "/qwen3-8b-ascend" },
          "tier": 0,
          "weight": 2000
        },
        {
          "id": "h100",
          "target": { "path": "/qwen3-8b-h100" },
          "tier": 0,
          "weight": 6000
        },
        {
          "id": "rtx3090",
          "target": { "path": "/qwen3-8b-3090" },
          "tier": 0,
          "weight": 2000
        }
      ]
    }
  }
}
```

此外，限流等扩展插件可直接写入 `spec.gateway.extraPlugins` 原样下发到对应模型路由，而认证、密钥与决策表等安全核心字段仍受控制器保护，禁止通过扩展字段覆盖。

## 04 流量调度与弹性伸缩：容灾、SLO 扩缩与权重联动

在同构与异构混合的集群中，流量分流、故障切换与弹性扩缩必须形成闭环，才能既不浪费算力，又守住业务体验。

### 权重归一化、成员掉线与备用层重放

同一优先级（`tier`）内，网关按权重随机分流，权重支持三种来源：**平均分配**（未配置 `trafficPolicy` 时的默认行为）、**自动分配**（由 `decision-gen` 按副本数计算并随扩缩动态更新，需手动开启）与**手动指定**（适合不同硬件性能差距明显的场景）。

`trafficPolicy` 中填写的是相对期望比例，实际下发给网关的生效权重由 `autoconfig` 按**万分制**重新归一化：先剔除未就绪成员，再使用**最大余数法**将健康成员权重归一化至总和精确等于 `10000`（保证相同输入得到确定性输出，避免无意义配置刷新）。以 60 : 20 : 20 配置为例，当昇腾 910B3 掉线后，流量自动重分配如下：

| 硬件       | 期望权重 | 掉线后实际生效权重 |
| ---------- | -------- | ------------------ |
| H100       | 60       | 7,500（75%）       |
| 昇腾 910B3 | 20       | 0（移出决策表）    |
| RTX 3090   | 20       | 2,500（25%）       |

实际生效权重会回写至 `ModelFleet` 的 `status` 字段，可直接查看。此外还需注意两点细节：第一，未就绪成员会被直接**移出决策表**（而非保留为 0 权重，避免被选作溢出落点；仅保留默认成员作为无可用成员时的兜底）；第二，主动下线某类硬件时只需设为 `disabled: true`，其优先级高于自动策略，若全部成员均停用则会直接撤销路由。

若团队希望预留一批备用算力应对高峰或故障，可将对应成员设为 `tier: 1`。正常流量仅访问第 0 层；当第 0 层返回 `429 / 502 / 503 / 504` 时，`ai-backend-router` 会在响应打标并记录已尝试层级，Envoy 识别后使用原始路径与请求体在**网关内部重放请求**，跳过已失败层级切入备用硬件，全过程调用方无感。该机制的边界也明确可控：网关默认缓存请求体上限为 **16 MiB**，且仅覆盖首字节返回前的错误（流式输出中途断流无法重放）；由于备用卡平时闲置，默认所有硬件均位于第 0 层。

### 统一 SLO、按硬件扩缩与自动权重联动

对调用方而言，一个模型通常只需要一份统一的延迟与速度体验标准（SLO）；但不同芯片单副本能承载的并发差异显著，扩缩容必须精确到具体硬件。ModelSphere 的解法是：**整个服务共用一份 SLO，按硬件分别判定达标与计算副本数，再让流量比例跟随副本数自动调整。**

整个扩缩闭环由三个环节协同完成：

1. **指标采集**：从请求日志提取每次请求的**首字延迟（TTFT）**、输出速度（OTPS）与 `429` 数量，按服务分别写入 Prometheus；

2. **集中决策**：`decision-gen` 每 **60 秒**读取指标、SLO 目标与集群空闲卡数，计算出各服务的**目标副本数**并通过 HTTP 接口发布（直接给出目标值而非增减量，天然具备幂等性，重复执行不会多扩或多缩）；

3. **落地执行**：各服务对应的 `LLMScaler` 拉取自身决策并调整副本数。

SLO 通常在服务级保持统一（例如首字延迟 P80 ≤ 20 秒、单请求输出速度 P80 ≥ 20 token/s），但**达标判断按硬件独立进行**——如果 H100 首字延迟 10 秒而 RTX 3090 达到 30 秒，分开观测就能精准识别瓶颈在 RTX 3090 并只为其扩容；反过来只要每种硬件各自达标，整体服务必然达标。若某批较慢的卡专门承接低延迟敏感业务，也支持为单个成员单独放宽 SLO。这套 SLO 同时驱动两端：OpenResty 侧立即触发限流保护在服请求，`decision-gen` 侧同步触发扩容等待新副本就绪。

```yaml
sloRequirement:
  enabled: true
  extraSpec:
    ttft: # 首字延迟（TTFT），秒
      default: { metrics: [{ type: p80, threshold: 20 }] }
    otps: # 单请求输出速度，token/s
      default: { metrics: [{ type: p80, threshold: 20 }] }
```

副本上下限则取决于每种卡的资源规模，按硬件分别设置：

| 硬件     | 首字延迟目标 | 输出速度目标     | 副本范围 |
| -------- | ------------ | ---------------- | -------- |
| H100     | P80 ≤ 20 秒  | P80 ≥ 20 token/s | 1 到 3   |
| RTX 3090 | 同上         | 同上             | 1 到 4   |

为兼顾突发响应与集群稳定，默认扩缩策略遵循“**扩得快、缩得慢**”原则（参数均可按需调整，每次至少变更 1 个副本且严格受硬件副本上下限约束）：

| 场景            | 默认触发条件                              | 调整动作                                                 |
| --------------- | ----------------------------------------- | -------------------------------------------------------- |
| 请求被拒（429） | 2 分钟内 429 占比 ≥ 5%，且不少于 5 个请求 | 立即扩容；若延迟同时超标最高扩至 1.5 倍，否则最高 1.2 倍 |
| 延迟不达标      | 5 分钟内指标超过目标，且不少于 20 个请求  | 扩容约 15%，距上次变更至少间隔 15 分钟                   |
| 算力余量充足    | 连续 20 分钟明显优于目标，且几乎无 429    | 缩容约 15%，距上次变更至少间隔 30 分钟                   |

同时内置三条防抖约束：**样本太少不扩容**（设置最低请求数门槛）、**达标不等于立即缩容**（需首字延迟低于目标一半且输出速度高于目标两倍才判定有余量）、**指标缺失保持不动**（避免日志中断被误判为零流量）。分配显卡时，`decision-gen` 按 GPU 型号划分独立资源池，H100 服务只在 H100 池内竞争；同池算力紧张时高优先级服务优先获得副本，必要时可使低优先级服务缩容腾卡（仍不低于其副本下限）。

每轮算完副本数后，若开启了自动权重，`decision-gen` 会按所有第 0 层成员的目标副本数等比计算新权重（总和为 100；只要有副本，权重至少为 1，避免因取整归零而分不到流量）并写回 `ModelFleet.trafficPolicy`。例如 H100 从 2 副本扩至 3 副本、RTX 3090 保持 1 副本，权重自动从 67 : 33 变为 75 : 25：

```yaml
trafficPolicy:
  revision: 8
  reason: 'v0: tier 0, weight by committed replicas (h100=3, rtx3090=1)'
  members:
    - { name: h100, tier: 0, weight: 75 }
    - { name: rtx3090, tier: 0, weight: 25 }
```

写入过程同样带三道安全锁：**权重未变不写入（避免多余网关推送）、成员状态不全或全为 0 副本时不写入**、**已由人工配置时不覆盖**（直接报告冲突）。随后由 `autoconfig` 接手归一化并下发网关，解耦了决策与数据面。

## 05 统一认证与新硬件接入：配置驱动、零改代码

### 两段密钥隔离与 `APIConsumer` 多租户治理

硬件切换不应迫使业务方更换密钥，ModelSphere 将所有认证收拢在网关层，并采用**两段密钥机制**：调用方密钥仅在网关生效，验权通过后由 `ai-proxy` 替换为访问 OpenResty 的内部密钥——既让每个调用方拥有独立凭证、后端仅维护一把内部密钥，也阻止了调用方绕过网关直连底层硬件（控制器还会拦截将内部密钥误发给调用方的错误配置）。

调用方通过 `APIConsumer` 资源声明管理：

```yaml
apiVersion: routing.modelsphere.dev/v1alpha1
kind: APIConsumer
metadata: { name: tenant-a, namespace: llm-route }
spec:
  gateway: { namespace: higress-system }
  credentialsSecretRef: tenant-a-keys # Secret 中的每个值均为有效密钥
  models: # 可选：为该调用方绑定专属模型名
    - { name: qwen, fleet: qwen3-8b }
```

这种声明式设计让运维极其轻便：**新增租户只需建 Secret 与 `APIConsumer`、无需发版**；**密钥轮换只需先追加新密钥、待业务切换后删除旧密钥、全程无中断**；借助 `models` 绑定还能实现**同名模型按租户路由至不同硬件组合**（生效后该调用方仅可访问已绑定的模型名）。

### 接入新硬件：只需配方与映射表，不改代码

要让模型跑在一种新加速卡上，平台只需回答两件事：**模型在这张卡上怎么跑**（由模型配方定义），以及**如何在 Kubernetes 集群里申请到这张卡**（由部署服务 `swiss` 的硬件映射表翻译）。

不同厂商的 K8s 资源名与节点标签各不相同，配方只需声明厂商、型号与卡数，由 `swiss` 查表自动生成 Pod 资源申请与节点亲和规则（确保 910B4 配方不会被调度到 910B3 节点，标签命名差异也可通过别名映射解决）：

```yaml
nodes:
  gpus:
    - vendor: nvidia
      resource: nvidia.com/gpu # 申请的设备资源名
      labelKey: nvidia.com/gpu.product # 识别芯片型号的节点标签
    - vendor: ascend
      resource: huawei.com/Ascend910
      labelKey: accelerator/huawei-ascend910
```

配方与映射表均为纯配置，网关、路由与调用方无需改动一行代码。接入一款新芯片只需三步：

1. **节点入群**：安装驱动与设备插件（NVIDIA 由 GPU Operator 自动打标；昇腾需按 [昇腾节点接入文档（add-ascend-node.md）](https://github.com/modelsphere/modelsphere/blob/v0.2.0/docs/add-ascend-node.md) 手动添加 `accelerator/huawei-ascend910` 标签）；

2. **确认映射**：默认映射表已内置 **NVIDIA、昇腾、寒武纪、海光与 AMD**，其余厂商追加一条配置即可；

3. **准备配方**：选定引擎与镜像、完成参数调优并收录进模型目录。

其中第 3 步最决定最终推理性能。目前寒武纪、海光与 AMD 的设备映射已就绪，对应模型配方正持续完善中，非常欢迎社区开发者共同贡献。

## 06 演进方向

异构推理架构仍在持续演进，后续我们将进一步优化自动权重分配、SLO 统一配置、跨硬件弹性扩容与过载切换，以及多轮对话的会话粘性。

ModelSphere 0.2.0 的异构推理设计，没有试图抹平不同芯片的底层差异，而是让每种加速卡以最适合自己的引擎与配方跑出最佳状态，再在统一入口合成为单一模型服务——手里有什么卡就能用什么卡，调用方始终只面对一个模型。

如果你想在自己的异构集群上验证这套架构，或为更多加速卡贡献实测配方，可以通过以下入口获取新版本与全部配方：

👉 **浏览全部模型与部署配方**：[ModelSphere 模型目录](https://modelsphere.tech/models)

👉 **查看 0.2.0 完整发版说明与下载**：[ModelSphere v0.2.0 Release](https://github.com/modelsphere/modelsphere/releases/tag/v0.2.0)

👉 **获取源码与参与社区共建**：[ModelSphere 主仓库](https://github.com/modelsphere/modelsphere)

欢迎到 GitHub 提 Issue 或 PR 交流异构部署实战经验；如果这篇架构拆解对你的团队有帮助，也欢迎顺手给 **ModelSphere 点个 Star ⭐**，一起打磨开放兼容的异构算力推理底座。
