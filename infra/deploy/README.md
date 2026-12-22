# 首次部署与自动更新

本页描述生产部署。测试环境使用[内置目录的 develop 镜像](../catalog/README.md)，无需单独的目录服务。

官网和模型目录分别发布到 Docker Hub 的 `4pdosc/modelsphere-website` 和 `4pdosc/catalog-mirror`，使用各自的 `:production` 和 `:production-sha-<完整提交 SHA>` 标签。两个仓库的 GitHub Actions 使用 `DOCKERHUB_USERNAME` 和 `DOCKERHUB_TOKEN` 推送镜像。服务器只需拉取权限。

**先上线并验收[模型目录](#模型目录先于官网上线)，再切换官网。** Docker Hub 发布后，腾讯云和公司 Harbor 的同步可能有延迟。切换镜像源前，先在目标仓库核对 `:production` 对应的提交和目标版本一致，再用目录的 `/healthz`、官网的 `/version.json` 确认实际运行版本。

| 拉取来源 | `IMAGE_PREFIX` | 官网正式镜像 |
| --- | --- | --- |
| 腾讯云（默认） | `modelsphere.tencentcloudcr.com/4pdosc` | `modelsphere.tencentcloudcr.com/4pdosc/modelsphere-website:production` |
| 公司 Harbor | `harbor.4pd.io/hardcore-tech` | `harbor.4pd.io/hardcore-tech/modelsphere-website:production` |
| Docker Hub | `docker.io/4pdosc` | `docker.io/4pdosc/modelsphere-website:production` |

## 安装官网更新器

生产服务器使用 Linux、rootful Docker、Bash、curl（系统 CA）、jq、flock 和 GNU coreutils。更新脚本由 root 运行。容器内的 Nginx 用 UID 101 读取只读挂载的证书。服务器需要能访问选定的镜像源。官网容器只发布 `127.0.0.1:18443 → 8443/tcp`，运维管理同一台宿主机上的公网 80/443 入口。

1. 在 `infra/deploy/` 目录安装更新脚本。以下命令使用腾讯云。若选择其他镜像源，请将此处和第 4 步的前缀一起替换。若镜像源要求认证，请用只读账号执行登录命令。

```sh
sudo install -m 0755 update-production.sh /usr/local/sbin/modelsphere-website-production-update
IMAGE_PREFIX=modelsphere.tencentcloudcr.com/4pdosc
# 仅在镜像源需要认证时登录
sudo docker login "${IMAGE_PREFIX%%/*}"
```

2. 运维首次登记两条**宿主机上的绝对路径**，分别指向覆盖 `modelsphere.tech` 的 PEM 证书链和配套私钥。将示例替换为统一证书系统里的真实路径，可以使用不同的目录、原始文件名和续期软链接。

```sh
# 证书链文件（PEM，含站点证书和中间证书）
CERT_CHAIN_PATH='/统一证书目录/modelsphere.tech_bundle.pem'
# 与该证书配对的私钥文件（PEM）
PRIVATE_KEY_PATH='/统一私钥目录/modelsphere.tech.key'

sudo /usr/local/sbin/modelsphere-website-production-update \
  --configure-tls "$CERT_CHAIN_PATH" "$PRIVATE_KEY_PATH"
```

该命令只保存两个路径引用。入口 Nginx 和更新脚本均可通过 `/etc/modelsphere-website/tls-paths/fullchain.pem` 和 `privkey.pem` 读取当前证书。后续路径有变化时再执行此命令。旧安装在登记路径之前仍按原有的 `TLS_DIR` 或 Let's Encrypt 默认目录工作。登记后，手动运行和 cron 均优先使用已登记的路径。

3. 在同一终端先确认官网镜像的版本标签值与目标 `main` 提交一致，再运行更新器。

```sh
IMAGE="$IMAGE_PREFIX/modelsphere-website:production"
sudo docker pull "$IMAGE"
sudo docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$IMAGE"
```

脚本在宿主机生成仅包含本站证书链与私钥的受限快照，作为只读挂载提供给容器内的 Nginx。快照用于候选检查和回退，私钥不会写入镜像层。

```sh
sudo env IMAGE_PREFIX="$IMAGE_PREFIX" /usr/local/sbin/modelsphere-website-production-update
```

4. 首次成功后，将下列内容保存为 `/etc/cron.d/modelsphere-website-production`（root 所有，0644，文件末尾换行）。证书续期仍由证书系统负责；入口按现有流程 reload，应用在下次定时检查时加载新证书。

```cron
IMAGE_PREFIX=modelsphere.tencentcloudcr.com/4pdosc
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
*/5 * * * * root /usr/local/sbin/modelsphere-website-production-update >>/var/log/modelsphere-website-production.log 2>&1
```

**迁移已有服务器时**，先暂停官网 cron，按第 1 步重新安装更新脚本，保留原有证书配置。在第 3 步手动更新并[核对版本](#验证官网容器)后，把相同的 `IMAGE_PREFIX` 写入官网 cron，移除旧的 `IMAGE` 完整地址覆盖，再恢复定时任务。手动运行时传入的环境变量不会自动写入 cron。若测试站另有更新服务，也要将其镜像地址改为所选前缀下的 `modelsphere-website:develop`。

每次检查拉取 `:production` 并固定本地镜像 ID。镜像、证书和端口映射都相同时复用当前容器。更新时先在临时本机端口验证证书信任链、域名和 `/version.json`，再切到本机 18443 并复验。切换时有短暂停顿；正式端口检查失败会恢复旧容器。证书在宿主机续期后，下一次检查会加载新证书。证书与私钥不进入仓库、镜像或 GitHub Secrets。

## 模型目录先于官网上线

目录默认拉取 `modelsphere.tencentcloudcr.com/4pdosc/catalog-mirror:production`。同一个镜像包含只读服务、网页和 Git 历史，无需挂载数据卷。切换镜像源时，在目录部署脚本所在目录执行 `sudo env IMAGE_PREFIX=harbor.4pd.io/hardcore-tech bash install.sh`（以公司 Harbor 为例）。安装器验证成功后会将前缀写入 `/etc/cron.d/modelsphere-catalog`。手动运行目录更新器时，可用 `MIRROR_IMAGE` 临时指定完整镜像地址。

目录容器只在宿主机的 `127.0.0.1:18081` 提供服务。官网更新器只管理 18443，宿主机 Nginx 配置需单独应用。

**切换数据源前须手动验收。** 官网 Actions 不执行这些检查。以下命令从官网仓库根目录运行，验收脚本依赖 Bash、curl、jq 和 OpenSSL。

1. 按 [Catalog 国内部署说明](https://github.com/modelsphere/model-catalog/blob/master/deploy/mirror/README.md) 在官网服务器部署 `catalog-mirror` 并安装更新器。运行 `curl -fsS http://127.0.0.1:18081/healthz`，确认 `commit` 等于镜像对应的完整 Git 提交 SHA 且没有 `problem`。索引中的 `commit` 指向最近一次变更目录数据的提交，可能早于镜像版本。
2. 在宿主机执行 `CATALOG_PROBE_BASE=http://127.0.0.1:18081/model-catalog/ bash infra/deploy/check-catalog.sh`。通过后，将[入口配置](./modelsphere.tech.conf)的两个 `/model-catalog` 路由放入现有 HTTPS 虚拟主机，保留 `location /` 和证书。执行 `sudo nginx -t && sudo systemctl reload nginx`。此时原官网继续提供服务。
3. 手动执行 `bash infra/deploy/check-catalog.sh`，通过公网域名验证只读状态、目录地址、历史 YAML 摘要及指定提交的 HTML 报告。检查失败时保留当前官网，修复目录后重新验收。
4. 公网验收通过后再发布官网，先验收 `develop`，再发布 `main`。从 `/models` 打开一份配方、切换历史版本、复制 YAML 并查看性能报告。检查浏览器的数据请求都指向 `https://modelsphere.tech/model-catalog/`。GitHub 仓库和提交详情仍是外部链接。

需要回滚目录时，用固定版本镜像一并恢复服务和 Git 历史，重新运行验收脚本。若要撤回入口，先把官网固定到仍使用旧数据源的版本并验收，再撤回两个新增路由。

## 验证官网容器

在服务器上执行。保留 URL 中的域名可以验证证书并向 Nginx 发送正确的 TLS 服务器名称。

```sh
docker port modelsphere-website-production
curl --noproxy '*' --resolve 'modelsphere.tech:18443:127.0.0.1' https://modelsphere.tech:18443/version.json
```

端口输出应只有 `8443/tcp -> 127.0.0.1:18443`，版本应与本次发布的 `main` 提交一致。

## 公网入口（运维配置）

在现有入口 Nginx 中为官网增加独立的虚拟主机。以下示例假设入口运行在宿主机网络内；示例中的证书引用由第 2 步创建，系统 CA 路径请按操作系统调整。如果入口自身在独立容器网络内，它的 `127.0.0.1` 指向入口容器，需要先确认到宿主机回环端口的代理方式。

[下载入口 Nginx 配置](./modelsphere.tech.conf)。

入口配置完成后，先在客户端指定入口 IP 测试，保留域名以验证 TLS 证书和服务器名称：

```sh
curl --resolve 'modelsphere.tech:443:入口公网IP' https://modelsphere.tech/version.json
curl -sSI --resolve 'modelsphere.tech:443:入口公网IP' -H 'Accept-Language: en-US' https://modelsphere.tech/docs
```

版本应等于 `main` 的完整提交 SHA；英文入口应返回 302 至 `/en/docs?ms_auto=en`。同时检查首页、文档、博客和静态资源，未知路径应返回 HTTP 404。TLS 或版本验证未通过时，先修复目标服务器，再切换域名解析。

## 从 GitHub Pages 切回服务器

1. 确认服务器更新器已安装并启用，已拉取目标 `:production` 镜像；按上文分别验证本机 18443 和目标公网 443 入口。证书应覆盖实际使用的域名，`/version.json` 应返回目标 `main` SHA。
2. 验证通过后，由运维手动将 `modelsphere.tech` 的入口记录切到目标服务器。核对实际使用的 A、AAAA、CNAME 和 `www` 记录；保留或增加 IPv6、`www` 入口前，先确认目标入口的证书和转发也支持它们。不要只修改 A 记录而让原 AAAA 记录继续把部分访问导向 Pages。
3. DNS 缓存尚未过期时，部分客户端仍会访问旧 Pages，迁移期间保留旧站。解析更新后，从正常域名访问 `/version.json` 并复验主要页面，确认各入口都进入目标服务器。
4. 停止 Pages 发布流水线只会停止更新，修改 DNS 只会改变域名流量去向；二者都不会自动取消发布已有 Pages。待 DNS 缓存过期、服务器入口稳定后，如需下线旧 Pages，由运维在仓库 Settings → Pages 手动取消发布。

## 回滚官网镜像

需要临时固定官网旧版时，先暂停官网 cron。将下方 `SHA` 替换为已保留的完整 `main` 提交号，再运行更新器。`IMAGE` 指定的完整地址优先于 `IMAGE_PREFIX`。修复并验收后恢复 cron。

```sh
IMAGE_PREFIX=modelsphere.tencentcloudcr.com/4pdosc
SHA='<完整 main 提交 SHA>'
sudo env IMAGE="$IMAGE_PREFIX/modelsphere-website:production-sha-$SHA" \
  /usr/local/sbin/modelsphere-website-production-update
```
