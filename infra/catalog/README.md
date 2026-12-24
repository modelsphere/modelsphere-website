# 官网镜像中的 Model Catalog

测试和生产各部署一个 `4pdosc/modelsphere-website` 镜像。容器内的 Nginx 从同源 `/model-catalog/` 提供静态目录、配方历史和报告。服务器只需要拉取官网镜像，无需访问 GitHub 或挂载目录。

## 镜像与版本

| 分支 | 容器入口 | 仅供打包的基础镜像标签 | 部署标签 | 固定官网代码 | 固定官网和目录 |
| --- | --- | --- | --- | --- | --- |
| `develop` | HTTP 8080 | `:develop-base-<官网 SHA>` | `:develop` | `:sha-<官网 SHA>` | `:dev-<官网 SHA>-<目录 SHA>` |
| `main` | HTTPS 8443 | `:production-base-<官网 SHA>` | `:production` | `:production-sha-<官网 SHA>` | `:prod-<官网 SHA>-<目录 SHA>` |

标签中的两个 SHA 均为完整提交号。单 SHA 标签会随该官网版本的目录更新。双 SHA 标签用于构建候选镜像，回退时从成功发布的 Actions 摘要中选取已验收的双 SHA 标签或镜像摘要。

## 两种更新路径

- 官网代码合入 `develop` 或 `main` 后，Website checks 通过原有检查，发布对应分支的基础镜像，再调用 [catalog-update.yml](../../.github/workflows/catalog-update.yml) 打包目录并验证候选镜像。
- `main` 每小时第 7、22、37、52 分钟调度检查两个环境。若某个环境的 `linux/amd64` 和 `linux/arm64` 镜像均已匹配分支最新提交和上游最近成功的 Pages 提交，就跳过该环境。需要更新时，按摘要复用相应的干净基础镜像，避免累加目录层，也无需重新安装官网依赖、构建 Docusaurus 或运行全套浏览器测试。两个环境同时更新时共享一次目录导出。

### 官网 CI 失败或仍在运行时

如果分支最新提交的基础镜像尚未发布，定时任务会检查该环境当前部署标签（`:develop` 或 `:production`）的官网和目录版本。只有两个架构的版本一致且目录需要更新时，才会复用已发布官网提交对应的干净基础镜像。若首次发布尚未完成、对应基础镜像缺失或校验不通过，就跳过该环境。仓库鉴权或网络错误会让任务失败。

例如，`develop` 最新提交 B 的 CI 失败，测试镜像仍在使用提交 A。新目录发布后，定时任务用 `:develop-base-A` 重新打包并验证，更新 `:sha-A` 和 `:develop`。此时 `/version.json` 仍显示 A，`/model-catalog/manifest.json` 的 `revision` 变为新目录版本。Actions 导出摘要会记录本次复用的官网提交。

切换标签前会再次核对分支最新提交和上游 Pages 版本。复用已发布官网提交时，还会检查部署标签的官网和目录版本是否变化、最新提交的基础镜像是否已经发布。任一条件变化就放弃切换，避免覆盖新版本。

### 手动检查

手动检查单个环境时，打开 **Actions → Website checks → Run workflow**，选择 `develop` 或 `main` 并勾选 `catalog_only`。也可运行以下任一命令。

```sh
gh workflow run ci.yml --repo modelsphere/modelsphere-website --ref develop -f catalog_only=true
gh workflow run ci.yml --repo modelsphere/modelsphere-website --ref main -f catalog_only=true
```

手动任务和分支推送都要求使用分支最新提交的基础镜像。若该镜像缺失，等待完整的 Website checks 通过，或手动运行该分支的 Website checks 并取消勾选 `catalog_only`。

## 数据来源

只使用 `modelsphere/model-catalog` 同仓库 `master` 上推送或手工触发、成功结束的 `pages.yml`。按运行 ID 下载 `github-pages`，用对应提交的完整历史导出配方和报告。若需要跨库读取制品，可为官网配置仅有上游 Actions 读取权限的 `CATALOG_ACTIONS_READ`。制品过期或不可下载时，用 Node 24 在同一提交重建站点。已下载但格式或内容校验失败会中止发布。

导出任务不接收 Docker Hub 密钥。它生成带硬链接的 `catalog.tar`，通过工作流制品交给发布任务。发布任务使用组织级 `DOCKERHUB_USERNAME` 和 `DOCKERHUB_TOKEN` 推送双架构候选镜像，核对两种架构的版本标签，并通过对应环境的 HTTP 或 HTTPS 入口检查官网版本、目录索引、历史文件和报告安全响应头。确认官网和目录版本仍是最新后，再更新部署标签与单 SHA 标签。

## 服务器切换

生产环境的 TLS、更新器和旧入口迁移见[正式服务器部署](../deploy/README.md)。下面以测试服务器为例。

原来的 `/opt/modelsphere/catalog` 挂载会遮住内置数据。候选和正式容器均需移除旧挂载。先保留旧目录和旧镜像用于回退，停止单独的目录更新定时器。继续通过官网更新器跟踪 `modelsphere.tencentcloudcr.com/4pdosc/modelsphere-website:develop` 或 `harbor.4pd.io/hardcore-tech/modelsphere-website:develop`。

```sh
curl -fsS http://127.0.0.1:40211/version.json | jq .commit
curl -fsS http://127.0.0.1:40211/model-catalog/manifest.json | jq '{revision, commit}'
CATALOG_PROBE_BASE=http://127.0.0.1:40211/model-catalog/ \
  CATALOG_REVISION="$EXPECTED_CATALOG_SHA" bash infra/deploy/check-catalog.sh
```

`version.json` 的 `commit` 是官网提交。`manifest.json` 的 `revision` 是上游 Pages 源码提交，`commit` 是最近一次目录数据变更，二者可能不同。回退时使用 `dev-<官网 SHA>-<目录 SHA>` 或镜像 digest。

## 本地验证

在官网仓库运行以下离线测试，检查目录导出、基础镜像选择和发布前的版本校验。

```sh
python3 -B infra/catalog/test_export.py
bash infra/catalog/test-plan.sh
bash infra/catalog/test-publish.sh
```

要复现真实导出，在上游指定提交的干净、完整检出中执行下列命令。Python 需要支持 tarfile 的 data 过滤器。将第一个参数换成下载得到的 `artifact.tar` 路径可验证复用 Pages 产物的路径。

```sh
export CATALOG_REVISION=$(git rev-parse HEAD)
bash "$WEBSITE/infra/catalog/prepare.sh" "" "$PWD/dist/package"
```
