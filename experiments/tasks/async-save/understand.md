只读源码，不执行项目或测试，不修改文件。个人资料页和团队设置页的 draft 分别为「小林」和「研发」，saving 都是 false，notice 都是「旧提示」。先后调用 saveProfile 和 saveTeam，两个 SDK 请求都尚未完成。团队先返回 {ok:false,message:"重名"}，等该页操作结束后，个人资料才返回 {ok:true}。

请只返回一个 JSON 对象，包含 teamPending（两个请求未完成时的团队页）、teamDone（团队页操作完成时的团队页）、profilePending（团队页操作完成时的个人页）、profileDone（个人页完成时的个人页）。每个值均为含 draft、saving、notice 的对象。
