# 漫画校对

本地按 [整站说明](../CLAUDE.md) 启动。comic_demo.py 在回环地址挂载两个 WSGI 应用，分别在 .beta-state/comic-demo 下的 zh 与 intl 保存模拟目录和 feedback.sqlite3。设置 REVIEW_COMIC_DEMO=0 可以关闭。样例使用 sky.svg，确认门槛设为三人，仅用于复现流程。

- public/app.js 负责翻页预取、原文切换、标记和提交。guide.js 与 i18n.js 负责引导与语言文案。server.py 处理页面、访问、留言、确认及标记。文本、排版、画面、其他对应 text、layout、image、other。
- 正式环境按语种组分进程，分别配置 COMIC_STATE、COMIC_MANIFEST、COMIC_ORIGIN、COMIC_CDN 和 COMIC_TARGET。中文使用 COMIC_ZH_ONLY=1。每份目录、反馈库和阅读者标识独立，后台按版本、语言、话、页关联，数据只读。
- import_pages.py、package_hpmor.py 用于素材整理，bundle_r2.py 与 read-worker.mjs 对应分包和按索引读取。初始十语包包含英文，中文后续另行追加。重新打包前核对两组清单及共用英文页，避免单独一组覆盖合并后的线上索引。pack.py 用于生成离线示例和源码包。此仓库不附真实画稿、线上索引或云端密钥。
