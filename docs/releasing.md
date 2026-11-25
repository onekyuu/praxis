# 发布到 npm

发布工作流由稳定版本标签（如 `v1.2.3`）触发。它从对应提交打包一次，将同一份归档发布到公共 npm 和 GitHub Releases。

## 配置 npm 发布权限

在 npm 的包设置中为本仓库添加 GitHub Actions 可信发布者，工作流文件名填写 `release.yml`，允许直接执行 `npm publish`。工作流使用 GitHub 托管的 runner 和 OIDC 获取短期凭据。[npm 可信发布配置](https://docs.npmjs.com/trusted-publishers/)

首次建包时，如果尚不能为该包配置可信发布者，可先完成下方版本准备，下载 Actions 中 prepare 作业生成的归档，再由拥有该 scope 发布权限的维护者在归档所在目录执行 `npm publish ./文件名.tgz --access public --registry=https://registry.npmjs.org` 并完成身份验证。随后配置可信发布者，重跑该标签失败的发布作业，以补齐 GitHub Release。

## 发布一个版本

1. 在发版 PR 中更新 `package.json` 的版本和 [CHANGELOG](../CHANGELOG.md)。更新记录标题使用 `## [X.Y.Z] - YYYY-MM-DD`。
2. PR 合入 `main` 后，确认发版提交的版本和变更记录匹配。在该提交上创建带注释的 `vX.Y.Z` 标签，并单独推送这个标签。
3. 在 Actions 查看 Release 工作流。它会检查标签对应的提交属于 `main`，运行格式、类型和测试检查，再生成发布归档。
4. 发布完成后，从仓库目录之外运行 `npm view @onekyuu/praxis@latest version --registry=https://registry.npmjs.org`，核对公开版本和 GitHub Release 附件。

如果发布中断，先处理失败原因，再对同一标签选择 **Re-run failed jobs**。工作流会核对已发布归档的摘要并补齐缺失产物。同一版本内容有冲突时，先核对发版提交和已有归档。更正已发布内容需要新版本。
