请实现个人资料页 saveProfile 和团队设置页 saveTeam 的保存操作。调用时将当前 draft 原样提交给传入的 save 一次。等待中 saving 为 true，清除旧 notice，保留草稿。成功后清空草稿，notice 设为「已保存」。失败时保留草稿，notice 显示 SDK 返回的 message。两种结果都要结束 saving，页面操作在处理结果后正常完成。

SDK 只会兑现约定的结果对象。两个页面可独立操作，同一页保存期间不会再次提交或编辑。保留现有文件入口、类型签名与配置。使用 Node 24 和已有 tsc，无需安装依赖。
