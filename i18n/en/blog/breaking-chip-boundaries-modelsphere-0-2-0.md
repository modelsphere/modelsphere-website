---
title: 'Breaking Chip Boundaries: A Deep Dive into the Heterogeneous Inference Architecture of ModelSphere 0.2.0'
summary: 'ModelSphere 0.2.0 lets you serve one model across multiple types of accelerators. This guide walks you through deployment in three steps, then explores how ModelSphere synchronizes configurations, routes requests with Wasm, scales replicas against service-level objectives (SLOs), and centralizes authentication.'
cover:
  src: cover.en.png
  alt: 'Cover: Breaking Chip Boundaries: A Deep Dive into the Heterogeneous Inference Architecture of ModelSphere 0.2.0'
  width: 1920
  height: 1080
---

Many teams buy compute capacity in stages. You might start with H100s, add RTX 6000Ds, and later bring in Ascend 910Bs. Traditionally, each accelerator type gets its own inference service and endpoint. Over time, two problems emerge. One service queues or throttles requests while another sits idle. And every time you add, remove, or replace hardware, you have to ask every client team to update its configuration.

**ModelSphere 0.2.0 introduces heterogeneous deployment. The same model can run on multiple accelerator types at once, with a single model name and a single endpoint for all clients.**

We’ll start with a working deployment, then trace how configuration changes reach the gateway, how requests move between routing tiers during failover, and how SLOs drive both replica counts and traffic weights. We’ll also see why adding hardware requires no changes to client credentials.

## 01. Serve One Model Across Multiple Accelerators in Three Steps

In this production deployment, `Qwen3-8B` runs on both **Ascend 910B3** and **RTX 3090** accelerators. The accelerators come from different vendors, and their host servers even use different CPU architectures (ARM and x86, respectively). Clients see a single model service called `qwen3-8b-mix`.

| Hardware           | Status | Traffic share |
| ------------------ | ------ | ------------- |
| Ascend 910B3 (ARM) | Ready  | 50%           |
| RTX 3090 (x86)     | Ready  | 50%           |

Clients specify `qwen3-8b-mix` just as they would for a model running on a single card. ModelSphere handles authentication, traffic distribution, and scaling. This has four practical benefits.

- **Put existing capacity to work.** Accelerators from different vendors and generations share the same workload, reducing idle time.
- **Change hardware without reconfiguring clients.** The model name and endpoint stay the same when you add or retire an accelerator type.
- **Fail over automatically.** If one type of accelerator goes offline, the remaining healthy members take over its traffic.
- **Manage replicas independently.** Set separate minimum and maximum replica counts for each accelerator type. NVIDIA GPU models also support autoscaling based on latency targets.

![Unified API for heterogeneous accelerators](Figure-01-EN.png)

_Figure 1. Clients use one model name and endpoint. Behind that endpoint, ModelSphere can pool H100, RTX 6000D, Ascend 910B, and other accelerators as needed._

### Deploy a Heterogeneous Service in the Console

The new service creation wizard in the ModelSphere 0.2.0 Console takes you through three steps.

**Step 1. Choose the model and hardware.** Under **Model Services**, create a service, choose the target model, and select the accelerator types you want to use. Pick a deployment recipe for each. A recipe specifies the inference engine, container image, number of cards, and launch parameters for a particular model and accelerator. For `Qwen3-8B`, select both `Ascend-910B3` (`vllm-tp1-910b`) and `NVIDIA-GeForce-RTX-3090` (`vllm-tp1-3090`).

![Model and hardware selection](Figure-02-EN.png)

_Figure 2. Select the model and target hardware, then assign a deployment recipe to each accelerator type._

**Step 2. Configure replicas and SLOs.** For each accelerator type, choose a fixed replica count or an autoscaling range, then set latency targets. For example, enable autoscaling on the `RTX 3090` from one to four cards. Set the **time to first token (TTFT)** target to `20,000 ms` and the inter-token interval to `50 ms`, equivalent to 20 tokens per second.

![Replica and SLO settings](Figure-03-EN.png)

_Figure 3. Configure fixed replica counts or autoscaling ranges and set TTFT and inter-token latency targets for each accelerator type._

**Step 3. Review and create both services.** Check the generated list of inference services, one for each accelerator type. Once you’ve verified the settings, deploy both with a single click.

![Deployment review](Figure-04-EN.png)

_Figure 4. Review the two generated service configurations and their card count ranges before deploying them together._

ModelSphere starts a separate inference service for each accelerator type. Once both are ready, it exposes them as a single model through an OpenAI-compatible API.

```bash
curl 'https://<gateway-host>/v1/chat/completions' \
  -H 'Authorization: Bearer <your-api-key>' \
  -H 'Content-Type: application/json' \
  -d '{"model":"qwen3-8b-mix","messages":[{"role":"user","content":"Hello"}]}'
```

The service details page shows two healthy members behind `qwen3-8b-mix`, one running on Ascend 910B3 and the other on RTX 3090. Each has an effective weight of `5,000` out of 10,000, giving them equal shares of traffic.

![Running model service](Figure-05-EN.png)

_Figure 5. Both members of the running `qwen3-8b-mix` service are in tier 0. Each has an effective traffic weight of 5,000 (50%)._

**Upgrade note.** If you’re upgrading from ModelSphere 0.1.0 to 0.2.0, complete the prerequisites in the [upgrade guide (upgrading.md)](https://github.com/modelsphere/modelsphere/blob/v0.2.0/docs/upgrading.md) first.

## 02. Run Inference Independently and Unify Access at the Gateway

There are two common approaches to heterogeneous inference. A single inference instance can distribute computation across different types of chips. Alternatively, each instance can run on one type of chip, with a shared endpoint presenting all instances as one model service.

ModelSphere takes the second approach because **the best way to run a given model varies considerably across accelerators**. For example, the tested recipes for `GLM-5.3-Flash` on these three hardware configurations even use different inference engines.

| Hardware         | Inference engine | Selected settings                                         |
| ---------------- | ---------------- | --------------------------------------------------------- |
| 8 × H100         | SGLang           | Prefill chunk size of 32,768, GPU memory fraction of 0.85 |
| 8 × B300         | SGLang           | FP8 KV cache, DeepGEMM MoE backend                        |
| 8 × Ascend 910B4 | vLLM-Ascend      | W8A8 quantized weights, CANN image                        |

A single configuration would limit the performance each accelerator could deliver. Unifying access at the gateway lets each hardware type use its best-established engine, quantization format, and launch parameters. It also simplifies support for new chips.

### Routing in Two Stages: Choose the Hardware, Then the Replica

ModelSphere 0.2.0 separates **hardware selection** from **replica selection** across three data plane layers.

![Two-stage routing](Figure-06-EN.png)

_Figure 6. The data plane selects hardware first and a replica second. The diagram also shows which fields in `ModelFleet` belong to the Console, decision-gen, and autoconfig._

- **Layer 1. The Higress gateway selects the hardware.** It extracts the model name from the request body, authenticates the client, tracks usage, and selects a hardware member by weight. It is the only data plane component that knows a single model spans multiple hardware types.
- **Layer 2. OpenResty and CART select the replica.** OpenResty checks health and controls concurrency. CART handles cache-aware routing. It uses a radix tree to track which replica most recently received each prefix and favors the replica with the longest matching prefix and an acceptable load.
- **Layer 3. The inference engine runs the computation.** Each accelerator type uses its own inference engine, container image, and tuning parameters.

In this architecture, replicas can reuse cached prefixes only within the same hardware group. That puts cache-aware routing in the second layer. The first layer only needs to divide traffic among hardware groups, so it can make lightweight decisions based on weights and health.

The control plane uses two Kubernetes custom resources to describe this topology. A `ModelRoute` represents a group of replicas on one hardware type. A `ModelFleet` combines multiple `ModelRoute` resources into one client-facing model service.

![Control and data planes](Figure-07-EN.png)

_Figure 7. The control plane (top) manages declarations and distributes configuration. It stays out of the inference request path in the data plane (bottom). If the control plane briefly goes offline, the gateway can continue serving requests with its current configuration._

### How Three Components Share One `ModelFleet` with Server-Side Apply

A single `ModelFleet` resource declares the model name, access permissions, hardware members, and traffic policy.

```yaml
apiVersion: routing.modelsphere.dev/v1alpha1
kind: ModelFleet
metadata:
  name: qwen3-8b
  namespace: llm-route
spec:
  modelName: qwen3-8b # Model name used by clients
  gateway:
    authConsumers: [tenant-a] # Tenants allowed to call this model
  members: # One member per hardware type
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
  trafficPolicy: # Desired traffic split
    members:
      - { name: h100, weight: 60 }
      - { name: ascend, weight: 20 }
      - { name: rtx3090, weight: 20 }
```

Three components maintain different parts of this object. The **Console** writes the member list and gateway settings. The policy component **decision-gen** writes `trafficPolicy`. The **autoconfig** controller reports the observed runtime state in `status`. Each declares ownership of its fields through Kubernetes **Server-Side Apply**. When the Console adds or removes a member, it leaves freshly calculated traffic weights intact.

## 03. From Declarative Configuration to Wasm Request Routing

In production, inference pods change frequently as services scale, restart, and roll out updates. Higress, OpenResty, CART, and the monitoring system all need current backend lists. The `autoconfig` controller keeps their configurations in sync in two stages.

### Stage 1. Track Replica Changes with `ModelRoute`

```yaml
kind: ModelRoute
spec:
  discovery: { service: qwen3-8b-h100 } # Discover backends through a Kubernetes Service
  cart:
    service: cart-qwen3-8b-h100
    outputConfigMap: llm-route/cart-qwen3-8b-h100-config
  nginx:
    route: qwen3-8b-h100 # Maps to /qwen3-8b-h100/
    outputConfigMap: llm-route/openresty-conf
    peers: # Higher numbers take precedence
      - { use: cart, priority: 3, maxConcurrencyFromBackend: true }
      - { use: backend, priority: 2, maxConcurrency: 100 }
      - { use: backend-svc, priority: 1 }
```

For each Service, `autoconfig` watches its `EndpointSlice` resources, selects ready endpoints, and excludes draining instances. It generates OpenResty routes, CART worker lists, and monitoring scrape configurations, then writes them to ConfigMaps. A sidecar sends `SIGHUP` to trigger a graceful reload **without interrupting active streaming requests**.

Three mechanisms help keep the service available.

- **Concurrency scales with replica count.** With `maxConcurrencyFromBackend` enabled, the CART concurrency limit equals the per-replica limit multiplied by the number of replicas. The limit increases as soon as the service scales out.
- **Routing has three fallback levels.** Requests normally go through CART for prefix cache affinity. If CART fails, OpenResty connects directly to inference pods. If `autoconfig` also fails and pod addresses become stale, traffic falls back to the Service’s ClusterIP.
- **Empty discovery results preserve the last valid configuration.** If discovery returns no endpoints, the controller marks the route as unready and keeps the previous configuration. A transient discovery failure can’t erase the entire route.

Kubernetes can take up to about a minute to propagate ConfigMap changes to pods. If a replica disappears during that window, OpenResty health checks remove it from rotation in the meantime.

### Stage 2. Generate Gateway Rules and the Wasm Plugin Chain from `ModelFleet`

The controller also watches the status of each `ModelRoute`. It translates each `ModelFleet` into one Ingress and a set of gateway plugin rules.

| Gateway object    | Configuration                                                     | Impact if missing                             |
| ----------------- | ----------------------------------------------------------------- | --------------------------------------------- |
| Ingress           | Match the model name in a request header and forward to OpenResty | Clients cannot reach the model                |
| key-auth          | List of authorized clients                                        | The route is exposed without authentication   |
| ai-proxy          | Internal key for gateway access to OpenResty                      | The upstream returns HTTP 401                 |
| ai-backend-router | Path, tier, and weight for each hardware member                   | Traffic cannot be split across hardware types |
| ai-statistics     | Usage fields to collect                                           | Usage data is missing                         |
| ai-stream-guard   | Parameters for detecting repetitive output in streams             | Repetition loops cannot be stopped            |

To avoid exposing an unprotected route during a partial failure, the controller **writes all plugin rules before creating the Ingress**. Deletion reverses that order. It removes the Ingress first, then clears the rules.

Higress stores the plugin rule list as a single structure. The controller reads the list, updates only the Ingress entries it owns, and writes back only when the content changes. This avoids unnecessary configuration pushes to every gateway instance.

Once a request enters the data plane, the gateway runs **seven Wasm plugins** in descending priority order. ModelSphere developed `model-binding`, `ai-backend-router`, and `ai-stream-guard`. The others come from the Higress community. Failure policies depend on each plugin’s role. For example, the gateway rejects requests if key validation or backend selection fails to load, but lets traffic through if statistics collection or repetition detection is unavailable.

| Plugin (priority)      | Responsibility                                                         | If the plugin fails to load |
| ---------------------- | ---------------------------------------------------------------------- | --------------------------- |
| model-router (900)     | Copy the request body’s `model` field into a header for route matching | Allow                       |
| key-auth (310)         | Validate the client key and permissions                                | Reject                      |
| model-binding (300)    | Resolve a client-defined model alias to the actual model               | Reject                      |
| ai-statistics (200)    | Record token usage by route, model, and client                         | Allow                       |
| ai-proxy (100)         | Substitute the internal upstream key and normalize the model name      | Allow                       |
| ai-backend-router (90) | Select the target hardware member and rewrite the request path         | Reject                      |
| ai-stream-guard (50)   | Stop streaming output that gets stuck in a repetition loop             | Allow                       |

Once it selects the hardware, `ai-backend-router` can use the same OpenResty upstream address for every member. It **rewrites the path prefix** to identify the target hardware, so no additional upstream cluster is needed.

```text
/v1/chat/completions  →  /qwen3-8b-ascend/v1/chat/completions
```

Adding or removing an accelerator type changes just one entry in the gateway’s routing table. Here’s the table generated from the earlier `ModelFleet` example.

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

You can specify additional plugins, such as rate limiters, in `spec.gateway.extraPlugins`. The controller passes them through unchanged to the appropriate model route. It prevents extensions from overriding protected fields for authentication, credentials, and routing decisions.

## 04. Coordinating Failover, SLO-Based Scaling, and Traffic Weights

In a cluster with multiple accelerator types and groups of identical replicas, traffic distribution, failover, and scaling need to work together. The goal is to use available capacity efficiently while meeting performance targets.

### Weight Normalization, Member Failures, and Retries on Standby Hardware

Within a priority tier (`tier`), the gateway selects members at random according to their weights. There are three ways to assign weights.

- **Equal distribution** is the default when no `trafficPolicy` is set.
- **Automatic distribution** is opt-in. Once enabled, `decision-gen` calculates weights from replica counts and updates them as services scale.
- **Manual distribution** is useful when accelerator types differ substantially in performance.

The weights in `trafficPolicy` express the desired relative proportions. Before sending effective weights to the gateway, `autoconfig` removes unready members and applies the **largest remainder method** to normalize the remaining weights to a total of exactly `10000`. Identical inputs always produce the same result, avoiding unnecessary configuration refreshes.

Suppose the configured ratio is 60\:20\:20. If the Ascend 910B3 member goes offline, the gateway redistributes traffic as follows.

| Hardware     | Desired weight | Effective weight after failure     |
| ------------ | -------------- | ---------------------------------- |
| H100         | 60             | 7,500 (75%)                        |
| Ascend 910B3 | 20             | 0 (removed from the routing table) |
| RTX 3090     | 20             | 2,500 (25%)                        |

You can inspect the effective weights in the `status` field of `ModelFleet`. Two details matter here.

First, **unready members are removed from the routing table**. Leaving them in the table with zero weight could make them targets for overflow traffic. Only the default member is retained as a fallback if no members are available.

Second, to deliberately take a hardware type out of service, set `disabled: true`. This setting takes precedence over the automatic policy. Disabling every member removes the route entirely.

To reserve capacity for demand spikes or failures, set the standby members to `tier: 1`. Normal traffic goes only to tier 0. If tier 0 returns HTTP `429`, `502`, `503`, or `504`, `ai-backend-router` marks the response and records which tiers have already been tried. Envoy detects the marker and **replays the request inside the gateway** using the original path and body. It skips failed tiers and switches to standby hardware without requiring the client to retry.

The gateway buffers up to **16 MiB** of request body data by default. It can replay requests only if the error occurs before the first response byte reaches the client. A stream that breaks midway cannot be replayed. Because standby accelerators normally sit idle, all hardware defaults to tier 0.

### One SLO, Independent Scaling, and Automatic Traffic Weights

Clients typically expect one set of latency and throughput targets for a model. But the concurrency a single replica can handle varies widely across accelerators. ModelSphere **shares one SLO across the service, evaluates compliance and calculates replica counts for each hardware type independently, then adjusts traffic shares to follow those counts.**

The scaling loop has three stages.

1. **Collect metrics.** Extract **time to first token (TTFT)** and output tokens per second (OTPS) for each request from the logs. Record these metrics and the number of HTTP `429` responses in Prometheus for each service.
2. **Calculate target counts.** Every **60 seconds**, `decision-gen` reads the metrics, SLO targets, and available accelerator counts. It calculates a **target replica count** for each service and publishes it over HTTP. Publishing an absolute target makes the operation idempotent. Applying the same decision twice cannot scale the service twice.
3. **Apply the decision.** Each service’s `LLMScaler` retrieves its target and adjusts the replica count.

A typical service-wide SLO might require a P80 TTFT of at most 20 seconds and a P80 per-request output rate of at least 20 tokens per second. **Each hardware type is evaluated separately.** If TTFT is 10 seconds on H100 and 30 seconds on RTX 3090, the measurements pinpoint the bottleneck. Only the RTX 3090 group needs to scale out. If every hardware group meets the same targets, the service as a whole meets them too.

You can relax the SLO for a particular member if you dedicate slower accelerators to workloads that tolerate higher latency. The same SLO drives two responses. OpenResty immediately throttles incoming traffic to protect requests already in progress, while `decision-gen` initiates scale-out so new replicas can come online.

Set the replica limits separately according to the capacity available for each accelerator type.

| Hardware | TTFT target      | Output rate target | Replica range |
| -------- | ---------------- | ------------------ | ------------- |
| H100     | P80 ≤ 20 seconds | P80 ≥ 20 tokens/s  | 1–3           |
| RTX 3090 | P80 ≤ 20 seconds | P80 ≥ 20 tokens/s  | 1–4           |

```yaml
sloRequirement:
  enabled: true
  extraSpec:
    ttft: # Time to first token (TTFT), in seconds
      default: { metrics: [{ type: p80, threshold: 20 }] }
    otps: # Per-request output rate, in tokens/s
      default: { metrics: [{ type: p80, threshold: 20 }] }
```

The default policy **scales out quickly and scales in gradually** to absorb bursts without destabilizing the cluster. All parameters are configurable. Each scaling action changes the count by at least one replica, subject to the minimum and maximum for that hardware type.

| Scenario                     | Default trigger                                                                                 | Action                                                                                                                 |
| ---------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Requests rejected (HTTP 429) | At least 5 requests in 2 minutes, with a 429 rate of at least 5%                                | Scale out immediately to as much as 1.5× the current count if latency also exceeds its target, or up to 1.2× otherwise |
| Latency target missed        | The metric exceeds its target over 5 minutes, with at least 20 requests                         | Scale out by about 15%, allowing at least 15 minutes since the last change                                             |
| Ample spare capacity         | Performance stays well ahead of target for 20 consecutive minutes, with almost no 429 responses | Scale in by about 15%, allowing at least 30 minutes since the last change                                              |

Three safeguards prevent the replica count from oscillating.

- **Too few samples block scale-out.** A minimum request count applies.
- **Meeting the SLO alone does not trigger scale-in.** To qualify as spare capacity, TTFT must be less than half its target and the output rate must exceed twice its target.
- **Missing metrics leave the count unchanged.** A logging outage should never look like zero traffic.

When assigning GPUs, `decision-gen` maintains a separate resource pool for each GPU model. H100 services compete only within the H100 pool. When capacity is scarce, higher-priority services receive replicas first. Lower-priority services may scale in to free up cards, but they retain their minimum replica counts.

With automatic weighting enabled, each decision cycle ends with `decision-gen` calculating weights in proportion to the target replica counts of all tier 0 members. The weights add up to 100. Each member with at least one replica gets a weight of at least 1 so rounding cannot cut off its traffic. The component writes the result to `ModelFleet.trafficPolicy`.

For example, if the H100 group scales from two replicas to three while the RTX 3090 group stays at one, the traffic split changes from 67\:33 to 75\:25.

```yaml
trafficPolicy:
  revision: 8
  reason: 'v0: tier 0, weight by committed replicas (h100=3, rtx3090=1)'
  members:
    - { name: h100, tier: 0, weight: 75 }
    - { name: rtx3090, tier: 0, weight: 25 }
```

Three checks govern the write. The component skips unchanged weights to avoid redundant gateway updates. It also skips the write if member status is incomplete or all replica counts are zero. If an operator has configured the weights manually, it reports a conflict and leaves them intact. Finally, `autoconfig` normalizes the weights and distributes them to the gateway, keeping scaling decisions separate from the data plane.

## 05. Centralized Authentication and Configuration-Only Hardware Support

### Separate Client and Backend Keys with `APIConsumer`

Switching hardware should never force a client to change its API key. ModelSphere centralizes authentication at the gateway and uses **two separate sets of credentials**. The gateway validates the client’s key, then `ai-proxy` replaces it with an internal key for OpenResty.

Each client gets its own credentials, while the backend maintains just one internal key. Clients cannot use their gateway credentials to access the underlying hardware directly. The controller also blocks configurations that would accidentally expose the internal key to a client.

Declare clients with the `APIConsumer` resource.

```yaml
apiVersion: routing.modelsphere.dev/v1alpha1
kind: APIConsumer
metadata: { name: tenant-a, namespace: llm-route }
spec:
  gateway: { namespace: higress-system }
  credentialsSecretRef: tenant-a-keys # Each value in the Secret is a valid key
  models: # Optional model name bindings for this client
    - { name: qwen, fleet: qwen3-8b }
```

This declarative approach simplifies three common tasks.

- **Onboard a tenant without a new release.** Create a Secret and an `APIConsumer`.
- **Rotate keys without downtime.** Add the new key, wait for the client to switch over, then remove the old key.
- **Route the same model name to different hardware combinations for different tenants.** Use `models` bindings to map each tenant’s model names to fleets. Once bindings take effect, the client can access only the bound model names.

### Add Hardware with a Recipe and a Mapping Entry

To run a model on a new accelerator, the platform needs to answer two questions. **How should the model run on this card?** The deployment recipe defines that. **How should Kubernetes allocate the card?** The deployment service, `swiss`, looks up the answer in its hardware mapping table.

Vendors use different Kubernetes resource names and node labels. A recipe only needs to specify the vendor, model, and card count. The `swiss` service looks up the mapping and generates pod resource requests and node affinity rules. These rules keep a 910B4 recipe from landing on a 910B3 node. Alias mappings handle differences in label names.

```yaml
nodes:
  gpus:
    - vendor: nvidia
      resource: nvidia.com/gpu # Requested device resource name
      labelKey: nvidia.com/gpu.product # Node label identifying the accelerator model
    - vendor: ascend
      resource: huawei.com/Ascend910
      labelKey: accelerator/huawei-ascend910
```

Both the recipe and the mapping table are configuration files. Adding a chip requires no code changes in the gateway, routing layer, or clients. There are three steps.

1. **Join the nodes to the cluster.** Install the drivers and device plugins. NVIDIA GPU Operator labels NVIDIA nodes automatically. For Ascend nodes, follow the [Ascend node setup guide (add-ascend-node.md)](https://github.com/modelsphere/modelsphere/blob/v0.2.0/docs/add-ascend-node.md) to add the `accelerator/huawei-ascend910` label manually.
2. **Verify the mapping.** The default table includes **NVIDIA, Ascend, Cambricon, Hygon, and AMD**. Add one entry for any other vendor.
3. **Prepare the recipe.** Select the engine and container image, tune the parameters, and add the recipe to the model catalog.

The third step has the greatest impact on inference performance. Device mappings for Cambricon, Hygon, and AMD are already available. Work on model recipes for these platforms continues, and we welcome contributions from the community.

## 06. What’s Next

We’re continuing to refine automatic weight allocation, unified SLO configuration, cross-hardware scaling, and failover under overload. We also plan to improve session affinity for multi-turn conversations.

ModelSphere 0.2.0 lets each accelerator run the engine and recipe that work best for it. The gateway brings those deployments together as a single model service. Teams can use the hardware they already have, and clients keep calling the same model.

To try the architecture on your own cluster or contribute tested recipes for more accelerators, start here.

👉 **Browse all models and deployment recipes**  
[ModelSphere Model Catalog](https://modelsphere.tech/models)

👉 **Read the full release notes and download version 0.2.0**  
[ModelSphere v0.2.0 Release](https://github.com/modelsphere/modelsphere/releases/tag/v0.2.0)

👉 **Get the source code and contribute**  
[ModelSphere GitHub Repository](https://github.com/modelsphere/modelsphere)

Share your experience running heterogeneous deployments by opening a GitHub issue or submitting a pull request. If this deep dive helped your team, **give ModelSphere a star on GitHub ⭐** and help us build an open inference platform that works across accelerators.
