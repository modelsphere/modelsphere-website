# develop 测试镜像中的 Model Catalog

官网在 `4pdosc/modelsphere-website:develop` 内提供 `/model-catalog/`。服务器只拉取官网镜像，不需要访问 GitHub 或维护第二个目录容器。此流程只更新测试标签，生产发布仍由 `main` 管理。

## 两种更新路径

- 官网代码合入 `develop` 后，Website checks 通过原有检查，发布 `develop-base-<官网 SHA>`。这个基础镜像仅供打包，不能直接部署。随后调用 [catalog-update.yml](../../.github/workflows/catalog-update.yml)。
- 定时检查只对比两个架构已发布的官网版本和最新成功的上游 Pages 提交。两者都一致时直接退出。数据变化时复用官网基础镜像，跳过官网安装、编译和浏览器测试。每次从干净的基础镜像 digest 开始，避免累加历史数据层。

GitHub 只在默认分支执行定时工作流。工作流仅在 `develop` 时，使用 **Actions → Website checks → Run workflow**，选择 `develop` 并勾选 `catalog_only`。也可执行

```sh
gh workflow run ci.yml --repo modelsphere/modelsphere-website --ref develop -f catalog_only=true
```

工作流进入默认分支后，每小时第 7、22、37、52 分钟检查一次。即使由默认分支调度，目标也始终为 `develop`。

## 数据来源

只使用 `modelsphere/model-catalog` 同仓库 `master` 上推送或手工触发、成功结束的 `pages.yml`。按运行 ID 下载 `github-pages`，用对应提交的完整历史导出配方和报告。若需要跨库读取制品，可为官网配置仅有上游 Actions 读取权限的 `CATALOG_ACTIONS_READ`。制品过期或不可下载时，用 Node 24 在同一提交重建站点。已下载但格式或内容校验失败会中止发布。

导出任务不接收 Docker Hub 密钥。它生成带硬链接的 `catalog.tar`，通过当前工作流的制品交给单独的发布任务。发布任务沿用官网 `DOCKERHUB_USERNAME` 和 `DOCKERHUB_TOKEN`。候选镜像通过双架构标签检查、官网版本、目录索引、历史文件和报告安全响应头检查后，再复查两个仓库的版本并更新测试标签。

## 测试服务器切换

原来的 `/opt/modelsphere/catalog` 挂载会遮住内置数据。候选和正式容器均需移除旧挂载。先保留旧目录和旧镜像用于回退，停止单独的目录更新定时器。继续通过官网更新器跟踪 `modelsphere.tencentcloudcr.com/4pdosc/modelsphere-website:develop` 或 `harbor.4pd.io/hardcore-tech/modelsphere-website:develop`。

```sh
curl -fsS http://127.0.0.1:40211/version.json | jq .commit
curl -fsS http://127.0.0.1:40211/model-catalog/manifest.json | jq '{revision, commit}'
CATALOG_PROBE_BASE=http://127.0.0.1:40211/model-catalog/ \
  CATALOG_REVISION="$EXPECTED_CATALOG_SHA" bash infra/deploy/check-catalog.sh
```

`version.json` 的 `commit` 是官网提交。`manifest.json` 的 `revision` 是上游 Pages 源码提交，`commit` 是最近一次目录数据变更，二者可能不同。回退时使用 `dev-<官网 SHA>-<目录 SHA>` 或镜像 digest。

## 本地验证

在官网仓库运行 `python3 -B infra/catalog/test_export.py`。要复现真实导出，在上游指定提交的干净、完整检出中执行下列命令。Python 需要支持 tarfile 的 data 过滤器。将第一个参数换成下载得到的 `artifact.tar` 路径可验证复用 Pages 产物的路径。

```sh
export CATALOG_REVISION=$(git rev-parse HEAD)
bash "$WEBSITE/infra/catalog/prepare.sh" "" "$PWD/dist/package"
```
