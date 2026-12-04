import { clientNames, type ClientId } from './contracts.js';

export type Language = 'zh' | 'ja' | 'en';

const ENGLISH = {
  help: {
    usage: 'Usage: praxis <command> [options]',
    commands: 'Commands',
    showUsage: 'Show command usage',
  },
  input: {
    missingCommand: 'Missing command.',
    unknownCommand: (command: string) => `Unknown command: ${command}`,
    unknownOption: (option: string) => `Unknown option: ${option}`,
    missingValue: (option: string) => `Option ${option} requires an argument.`,
    extraValue: (option: string) => `Option ${option} does not take a value.`,
    unexpectedArgument: (value: string) => `Unexpected argument: ${value}`,
    unsupportedLanguage: (value: string) => `Unsupported language: ${value}`,
    unsupportedClient: (value: string) => `Unsupported client: ${value}`,
    commandOption: (option: string, command: string) =>
      `Option ${option} is not allowed for ${command}.`,
    clientRequired: 'Specify --client codex, --client claude-code or --client pi.',
    installRequires: 'Non-interactive installation requires --yes.',
    uninstallRequires: 'Non-interactive removal requires --yes.',
    upgradeRequires: 'Non-interactive upgrade requires --yes.',
  },
  upgrade: {
    cancelled: 'Upgrade cancelled.',
    confirm: 'Apply this upgrade?',
    preview: 'Upgrade preview',
    cli: 'CLI version',
    latest: 'Target version',
    prefix: 'npm global prefix',
    install: 'Update the npm package',
    noPlugin: 'No Codex plugin to synchronize.',
    downgrade: 'The target version is older. Downgrade skipped.',
    failed: 'Upgrade failed.',
    retry: 'Resolve the reported issue and run praxis upgrade --client codex again.',
    stages: {
      ownership: 'Could not verify the npm global installation.',
      registry: 'Registry query failed.',
      install: 'npm installation failed.',
      verify: 'The installed version could not be verified against the target.',
      plugin: 'Codex plugin synchronization failed.',
    },
  },
  status: {
    heading: 'Installation status',
    failed: 'Could not check installation status.',
    version: 'Installed version',
    hostVersion: 'Codex plugin version',
    files: 'Files',
    publication: 'Publication',
    host: 'Codex status',
    next: 'Next step',
    tasks: 'Task execution',
    skillFiles: 'Skill files',
    hookFiles: 'Hook files',
    hookState: 'Hook trust/policy',
    hookStates: {
      available: 'Available',
      'pending-trust': 'Pending trust',
      disabled: 'Disabled',
      unknown: 'Unknown',
    },
    hookCoverage: {
      available:
        'Ordinary requests: The UserPromptSubmit reminder is enabled. Task execution remains unverified.',
      'pending-trust':
        'Ordinary requests: Trust the UserPromptSubmit reminder in the host to enable it.',
      disabled:
        'Ordinary requests: Automatic triggering is disabled for the UserPromptSubmit reminder.',
      unknown:
        'Ordinary requests: The UserPromptSubmit reminder is unverified. Check hook trust and policy in the host.',
    },
    explicitSkills: 'Explicit Skills',
    hookDefinitionsChanged:
      'Hook definitions changed. Review and trust the current hooks again in Codex.',
    taskVerification: { unverified: 'Unverified' },
    nextActions: {
      install: 'Run praxis install --client codex.',
      upgrade: 'Run praxis install --client codex to upgrade to the candidate version.',
      'repair-files': 'Run praxis install --client codex to repair missing plugin files.',
      'retry-attachment':
        'Run praxis install --client codex to retry connecting the published plugin to Codex.',
      reapply: 'Run the installation again.',
      'check-host': 'Check the Codex CLI and its configuration.',
      'resolve-conflict': 'Resolve the ownership conflict before retrying.',
      'enable-plugin': 'Enable Praxis in Codex.',
      'reload-or-start-new-session': 'Reload Codex or start a new session.',
    },
  },
  selectClient: 'Select a client',
  current: 'Current installation',
  resources: {
    absent: 'Not installed',
    complete: 'Files present',
    incomplete: 'Files missing',
    unverified: 'Files unverified',
  },
  hostStates: {
    'not-checked': 'Not checked',
    'source-conflict': 'Conflicting marketplace source',
    unregistered: 'Marketplace not registered',
    registered: 'Marketplace registered, plugin not installed',
    unconfirmed: 'Host state unconfirmed',
    enabled: 'Plugin enabled',
    disabled: 'Plugin disabled',
  },
  installPreview: 'Installation preview',
  uninstallPreview: 'Removal preview',
  client: 'Client',
  skills: 'Skills',
  guidance: 'Guidance',
  preflight: {
    candidateVersion: 'Candidate version',
    operation: 'Planned operation',
    dependencies: 'Required dependencies',
    requiredDependencies: 'Codex CLI and bundled package resources',
    maintenance: {
      'initial-install': 'First installation',
      'replace-version': 'Replace version',
      'repair-files': 'Repair missing files',
      'retry-attachment': 'Retry Codex attachment only',
      unchanged: 'No changes',
      blocked: 'Blocked',
    },
    alreadyCurrent: 'No changes needed.',
  },
  target: 'Target directory',
  deploymentLabel: 'File operation',
  deployment: { none: 'None', create: 'Create', replace: 'Replace', remove: 'Remove' },
  hostLabel: 'Codex actions',
  hostActions: {
    'add-source': 'Register marketplace',
    'install-plugin': 'Install plugin',
    'enable-plugin': 'Enable plugin',
    'refresh-plugin': 'Refresh plugin',
    'uninstall-plugin': 'Uninstall plugin',
    'remove-source': 'Unregister marketplace',
  },
  removeMarketplace: 'Remove the dedicated marketplace manifest.',
  retainPlugin: 'Keep plugin files and the marketplace because another scope still uses Praxis.',
  limitations: 'Compatibility limitations',
  conflicts: 'Conflicts',
  none: 'None',
  clearsLocalFiles:
    'Manual edits and extra files in the generated plugin directory will be deleted.',
  installConfirm: 'Apply this installation?',
  uninstallConfirm: 'Apply this removal?',
  yes: 'yes',
  no: 'no',
  confirmAnswer: 'Enter yes or no.',
  installCancelled: 'Installation cancelled.',
  uninstallCancelled: 'Removal cancelled.',
  installComplete: 'Installation complete. Reload Codex or start a new session.',
  uninstallComplete: 'Removal complete.',
  alreadyRemoved: 'There is no Praxis installation to remove.',
  installFailed: 'Installation failed.',
  uninstallFailed: 'Removal failed.',
  issues: {
    TARGET_UNOWNED: 'The target directory is not a verified Praxis installation.',
    SOURCE_CONFLICT: 'The Codex marketplace source could not be verified.',
    SHARED_SOURCE: 'The Codex marketplace is shared with another plugin.',
    PI_UNAVAILABLE: 'Pi CLI was not found.',
    PI_COMMAND_FAILED: 'Pi command failed.',
    PI_CAPABILITY_UNAVAILABLE: 'Pi CLI must support user package management with --no-approve.',
    CODEX_UNAVAILABLE: 'The Codex CLI was not found.',
    CODEX_CAPABILITY_UNAVAILABLE: 'A required Codex CLI capability could not be confirmed.',
    INVALID_PACKAGE_VERSION: 'The candidate package version could not be read.',
    PACKAGE_RESOURCE_MISSING: 'A required package resource is missing.',
    PACKAGE_RESOURCE_UNREADABLE: 'A required package resource could not be read.',
    INVALID_PLUGIN_REFERENCE: 'A package resource contains an invalid reference.',
    INSTALL_PREVIEW_CHANGED: 'The installation changed after preview. Run the installation again.',
    INVALID_HOST_RESPONSE: 'The Codex CLI returned an unexpected response.',
    CODEX_COMMAND_FAILED: 'A Codex command failed.',
    CLAUDE_CODE_UNAVAILABLE: 'The Claude Code CLI was not found.',
    CLAUDE_CODE_CAPABILITY_UNAVAILABLE:
      'A required Claude Code CLI capability could not be confirmed.',
    CLAUDE_CODE_COMMAND_FAILED: 'A Claude Code command failed.',
    POLICY_DENIED: 'The Codex policy denied this action.',
  },
  failureStep: 'Failed step',
  remainingFiles: 'Remaining files',
  remaining: {
    absent: 'No published files',
    previous: 'Previous files preserved',
    retained: 'Plugin files retained for another scope',
    pending: 'Published files awaiting attachment',
    attached: 'Published and attached',
    unverified: 'Files could not be verified',
  },
  recovery: {
    'retry-install': 'Run the installation again.',
    'retry-uninstall': 'Run the removal again.',
    'inspect-target': 'Check the target and marketplace ownership before retrying.',
    'restore-backup': 'Check the saved backup before restoring the previous installation.',
  },
};

export type CliMessages = typeof ENGLISH;

const CHINESE: CliMessages = {
  help: {
    usage: '用法: praxis <命令> [选项]',
    commands: '命令',
    showUsage: '显示命令用法',
  },
  input: {
    missingCommand: '请指定命令。',
    unknownCommand: (command) => `未知命令: ${command}`,
    unknownOption: (option) => `未知选项: ${option}`,
    missingValue: (option) => `选项 ${option} 需要参数值。`,
    extraValue: (option) => `选项 ${option} 无需参数值。`,
    unexpectedArgument: (value) => `多余的参数: ${value}`,
    unsupportedLanguage: (value) => `不支持的语言: ${value}`,
    unsupportedClient: (value) => `不支持的客户端: ${value}`,
    commandOption: (option, command) => `命令 ${command} 不接受选项 ${option}。`,
    clientRequired: '请指定 --client codex、--client claude-code 或 --client pi。',
    installRequires: '非交互安装需要 --yes。',
    uninstallRequires: '非交互卸载需要 --yes。',
    upgradeRequires: '非交互升级需要 --yes。',
  },
  upgrade: {
    cancelled: '已取消升级。',
    confirm: '确认执行升级？',
    preview: '升级摘要',
    cli: 'CLI 版本',
    latest: '目标版本',
    prefix: 'npm 全局前缀',
    install: '更新 npm 包',
    noPlugin: '当前没有需要同步的 Codex 插件。',
    downgrade: '目标版本更旧，已跳过降级。',
    failed: '升级失败。',
    retry: '处理所报告的问题后重新运行 praxis upgrade --client codex。',
    stages: {
      ownership: '无法核实 npm 全局安装归属。',
      registry: '查询 registry 失败。',
      install: 'npm 安装失败。',
      verify: '无法确认已安装版本与目标版本一致。',
      plugin: '同步 Codex 插件失败。',
    },
  },
  status: {
    heading: '当前安装状态',
    failed: '无法查询安装状态。',
    version: '已安装版本',
    hostVersion: 'Codex 插件版本',
    files: '文件',
    publication: '发布状态',
    host: 'Codex 状态',
    next: '下一步',
    tasks: '任务执行',
    skillFiles: 'Skill 文件',
    hookFiles: '钩子文件',
    hookState: '钩子信任或策略',
    hookStates: {
      available: '可用',
      'pending-trust': '待信任',
      disabled: '已禁用',
      unknown: '未知',
    },
    hookCoverage: {
      available: '普通请求：请求开始提醒（UserPromptSubmit）已启用，具体任务执行情况仍需核实。',
      'pending-trust': '普通请求：需在宿主中信任请求开始提醒（UserPromptSubmit）才能自动触发。',
      disabled: '普通请求：请求开始提醒（UserPromptSubmit）已禁用。',
      unknown:
        '普通请求：请求开始提醒（UserPromptSubmit）的启用状态未知，请在宿主中检查信任和策略。',
    },
    explicitSkills: '可显式调用的 Skill',
    hookDefinitionsChanged: '钩子定义已变化，请在 Codex 中审阅并重新信任当前钩子。',
    taskVerification: { unverified: '未验证' },
    nextActions: {
      install: '运行 praxis install --client codex 安装。',
      upgrade: '请运行 praxis install --client codex 升级至候选版本。',
      'repair-files': '请运行 praxis install --client codex 修复缺失的插件文件。',
      'retry-attachment': '请运行 praxis install --client codex 重试将已发布的插件接入 Codex。',
      reapply: '请重新运行安装。',
      'check-host': '请检查 Codex CLI 和配置。',
      'resolve-conflict': '请处理归属冲突后重试。',
      'enable-plugin': '请在 Codex 中启用 Praxis。',
      'reload-or-start-new-session': '请重载 Codex 或新建会话。',
    },
  },
  selectClient: '选择客户端',
  current: '当前安装状态',
  resources: {
    absent: '未安装',
    complete: '文件齐全',
    incomplete: '文件缺失',
    unverified: '文件未核实',
  },
  hostStates: {
    'not-checked': '未检查',
    'source-conflict': 'marketplace 来源冲突',
    unregistered: 'marketplace 未注册',
    registered: 'marketplace 已注册，插件未安装',
    unconfirmed: '宿主状态未确认',
    enabled: '插件已启用',
    disabled: '插件已禁用',
  },
  installPreview: '安装摘要',
  uninstallPreview: '卸载摘要',
  client: '客户端',
  skills: '任务入口',
  guidance: '随附规范',
  preflight: {
    candidateVersion: '候选版本',
    operation: '计划动作',
    dependencies: '必要依赖',
    requiredDependencies: 'Codex CLI 和包内必需资源',
    maintenance: {
      'initial-install': '首次安装',
      'replace-version': '替换版本',
      'repair-files': '修复缺失文件',
      'retry-attachment': '仅重试 Codex 接入',
      unchanged: '无需变更',
      blocked: '安装受阻',
    },
    alreadyCurrent: '无需变更。',
  },
  target: '目标目录',
  deploymentLabel: '文件操作',
  deployment: { none: '无', create: '新建', replace: '替换', remove: '移除' },
  hostLabel: 'Codex 操作',
  hostActions: {
    'add-source': '注册 marketplace',
    'install-plugin': '安装插件',
    'enable-plugin': '启用插件',
    'refresh-plugin': '刷新插件',
    'uninstall-plugin': '卸载插件',
    'remove-source': '注销 marketplace',
  },
  removeMarketplace: '删除专用 marketplace 清单。',
  retainPlugin: '其他 scope 仍在使用 Praxis，保留插件文件和 marketplace。',
  limitations: '兼容限制',
  conflicts: '冲突',
  none: '无',
  clearsLocalFiles: '生成目录内的手工修改和额外文件将被清除。',
  installConfirm: '确认执行安装？',
  uninstallConfirm: '确认执行卸载？',
  yes: '是',
  no: '否',
  confirmAnswer: '请输入是或否。',
  installCancelled: '已取消安装。',
  uninstallCancelled: '已取消卸载。',
  installComplete: '安装完成。请重载 Codex 或新建会话。',
  uninstallComplete: '卸载完成。',
  alreadyRemoved: '当前没有可卸载的 Praxis 安装。',
  installFailed: '安装失败。',
  uninstallFailed: '卸载失败。',
  issues: {
    TARGET_UNOWNED: '无法核实目标目录属于 Praxis。',
    SOURCE_CONFLICT: '无法核实 Codex marketplace 的来源。',
    SHARED_SOURCE: '另一个插件正在共用此 Codex marketplace。',
    PI_UNAVAILABLE: '找不到 Pi CLI。',
    PI_COMMAND_FAILED: 'Pi 命令执行失败。',
    PI_CAPABILITY_UNAVAILABLE: 'Pi CLI 需要支持通过 --no-approve 管理用户包。',
    CODEX_UNAVAILABLE: '找不到 Codex CLI。',
    CODEX_CAPABILITY_UNAVAILABLE: '无法确认 Codex CLI 支持必需操作。',
    INVALID_PACKAGE_VERSION: '无法读取候选包版本。',
    PACKAGE_RESOURCE_MISSING: '缺少必需的包内资源。',
    PACKAGE_RESOURCE_UNREADABLE: '无法读取必需的包内资源。',
    INVALID_PLUGIN_REFERENCE: '包内资源引用无效。',
    INSTALL_PREVIEW_CHANGED: '安装状态在预览后已变化，请重新运行安装。',
    INVALID_HOST_RESPONSE: 'Codex CLI 返回了无法识别的结果。',
    CODEX_COMMAND_FAILED: 'Codex 命令执行失败。',
    CLAUDE_CODE_UNAVAILABLE: '未找到 Claude Code CLI。',
    CLAUDE_CODE_CAPABILITY_UNAVAILABLE: '无法确认必要的 Claude Code CLI 能力。',
    CLAUDE_CODE_COMMAND_FAILED: 'Claude Code 命令执行失败。',
    POLICY_DENIED: 'Codex 策略拒绝了此操作。',
  },
  failureStep: '失败步骤',
  remainingFiles: '文件残留',
  remaining: {
    absent: '没有已发布的文件',
    previous: '旧文件已保留',
    retained: '用户级插件已卸载，文件为其他作用域保留',
    pending: '文件已发布，待接入',
    attached: '文件已发布并接入',
    unverified: '文件未能核实',
  },
  recovery: {
    'retry-install': '请重新运行安装。',
    'retry-uninstall': '请重新运行卸载。',
    'inspect-target': '请确认目标目录和 marketplace 的归属后重试。',
    'restore-backup': '请核对备份，再恢复上一次安装。',
  },
};

const JAPANESE: CliMessages = {
  help: {
    usage: '使い方: praxis <コマンド> [オプション]',
    commands: 'コマンド',
    showUsage: 'コマンドの使い方を表示',
  },
  input: {
    missingCommand: 'コマンドを指定してください。',
    unknownCommand: (command) => `不明なコマンド: ${command}`,
    unknownOption: (option) => `不明なオプション: ${option}`,
    missingValue: (option) => `オプション ${option} には値が必要です。`,
    extraValue: (option) => `オプション ${option} に値は指定できません。`,
    unexpectedArgument: (value) => `余分な引数: ${value}`,
    unsupportedLanguage: (value) => `対応していない言語: ${value}`,
    unsupportedClient: (value) => `対応していないクライアント: ${value}`,
    commandOption: (option, command) => `${command} コマンドでは ${option} を指定できません。`,
    clientRequired: '--client codex、--client claude-code または --client pi を指定してください。',
    installRequires: '非対話インストールには --yes が必要です。',
    uninstallRequires: '非対話でアンインストールするには、--yes を指定してください。',
    upgradeRequires: '非対話でアップグレードするには、--yes を指定してください。',
  },
  upgrade: {
    cancelled: 'アップグレードをキャンセルしました。',
    confirm: 'アップグレードを実行しますか？',
    preview: 'アップグレードの概要',
    cli: 'CLI バージョン',
    latest: '対象バージョン',
    prefix: 'npm のグローバルプレフィックス',
    install: 'npm パッケージを更新',
    noPlugin: '同期が必要な Codex プラグインはありません。',
    downgrade: '対象バージョンが古いため、ダウングレードをスキップしました。',
    failed: 'アップグレードに失敗しました。',
    retry: '報告された問題を解決し、praxis upgrade --client codex を再実行してください。',
    stages: {
      ownership: 'npm のグローバルインストールを確認できませんでした。',
      registry: 'レジストリの照会に失敗しました。',
      install: 'npm のインストールに失敗しました。',
      verify: 'インストール済みバージョンが対象バージョンと一致することを確認できませんでした。',
      plugin: 'Codex プラグインの同期に失敗しました。',
    },
  },
  status: {
    heading: 'インストール状況',
    failed: 'インストール状況を確認できませんでした。',
    version: 'インストール済みのバージョン',
    hostVersion: 'Codex プラグインのバージョン',
    files: 'ファイル',
    publication: '配置状況',
    host: 'Codex の状態',
    next: '次の手順',
    tasks: 'タスクの実行',
    skillFiles: 'Skill ファイル',
    hookFiles: 'フックファイル',
    hookState: 'フックの信頼・ポリシー',
    hookStates: {
      available: '利用可能',
      'pending-trust': '信頼待ち',
      disabled: '無効',
      unknown: '不明',
    },
    hookCoverage: {
      available:
        '通常の依頼：依頼開始時の通知（UserPromptSubmit）が有効です。タスク実行は未検証です。',
      'pending-trust':
        '通常の依頼：依頼開始時の通知（UserPromptSubmit）をホストで信頼してください。',
      disabled: '通常の依頼：依頼開始時の通知（UserPromptSubmit）が無効です。',
      unknown:
        '通常の依頼：依頼開始時の通知（UserPromptSubmit）は未検証です。ホストで信頼とポリシーを確認してください。',
    },
    explicitSkills: '明示的に呼び出せるスキル',
    hookDefinitionsChanged: 'フック定義が変わりました。Codex で確認し、再度信頼してください。',
    taskVerification: { unverified: '未検証' },
    nextActions: {
      install: 'praxis install --client codex を実行してください。',
      upgrade: 'praxis install --client codex を実行して候補バージョンに更新してください。',
      'repair-files':
        'praxis install --client codex を実行して不足しているプラグインファイルを修復してください。',
      'retry-attachment':
        'praxis install --client codex を実行して公開済みプラグインの Codex への接続をやり直してください。',
      reapply: 'インストールをもう一度実行してください。',
      'check-host': 'Codex CLI とその設定を確認してください。',
      'resolve-conflict': '所有権の競合を解消してから再試行してください。',
      'enable-plugin': 'Codex で Praxis を有効にしてください。',
      'reload-or-start-new-session':
        'Codex を再読み込みするか、新しいセッションを開始してください。',
    },
  },
  selectClient: 'クライアントを選択',
  current: '現在のインストール状況',
  resources: {
    absent: '未インストール',
    complete: 'ファイルは揃っています',
    incomplete: '不足しているファイルがあります',
    unverified: 'ファイルを確認できません',
  },
  hostStates: {
    'not-checked': '未確認',
    'source-conflict': 'マーケットプレイスの登録元が競合しています',
    unregistered: 'マーケットプレイスは未登録です',
    registered: 'マーケットプレイスは登録済み、プラグインは未インストールです',
    unconfirmed: 'Codex の状態を確認できません',
    enabled: 'プラグインは有効です',
    disabled: 'プラグインは無効です',
  },
  installPreview: 'インストールの概要',
  uninstallPreview: 'アンインストールの概要',
  client: 'クライアント',
  skills: 'スキル',
  guidance: '同梱ガイドライン',
  preflight: {
    candidateVersion: 'インストール予定バージョン',
    operation: '計画した操作',
    dependencies: '必要な依存関係',
    requiredDependencies: 'Codex CLI とパッケージの同梱リソース',
    maintenance: {
      'initial-install': '初回インストール',
      'replace-version': 'バージョンの置換',
      'repair-files': '不足ファイルの修復',
      'retry-attachment': 'Codex への登録のみ再試行',
      unchanged: '変更なし',
      blocked: 'インストール不可',
    },
    alreadyCurrent: '変更は不要です。',
  },
  target: '対象ディレクトリ',
  deploymentLabel: 'ファイル操作',
  deployment: { none: 'なし', create: '作成', replace: '置換', remove: '削除' },
  hostLabel: 'Codex の操作',
  hostActions: {
    'add-source': 'マーケットプレイスを登録',
    'install-plugin': 'プラグインをインストール',
    'enable-plugin': 'プラグインを有効化',
    'refresh-plugin': 'プラグインを更新',
    'uninstall-plugin': 'プラグインをアンインストール',
    'remove-source': 'マーケットプレイスの登録を解除',
  },
  removeMarketplace: '専用マーケットプレイスのマニフェストを削除します。',
  retainPlugin:
    '別のスコープが Praxis を使用しているため、プラグインのファイルとマーケットプレイスを保持します。',
  limitations: '互換性の制限',
  conflicts: '競合',
  none: 'なし',
  clearsLocalFiles: '生成先ディレクトリ内の手動編集と追加ファイルは削除されます。',
  installConfirm: 'インストールを実行しますか？',
  uninstallConfirm: 'アンインストールを実行しますか？',
  yes: 'はい',
  no: 'いいえ',
  confirmAnswer: '「はい」または「いいえ」を入力してください。',
  installCancelled: 'インストールをキャンセルしました。',
  uninstallCancelled: 'アンインストールをキャンセルしました。',
  installComplete:
    'インストールが完了しました。Codex を再読み込みするか、新しいセッションを開始してください。',
  uninstallComplete: 'アンインストールが完了しました。',
  alreadyRemoved: 'アンインストールできる Praxis はありません。',
  installFailed: 'インストールに失敗しました。',
  uninstallFailed: 'アンインストールに失敗しました。',
  issues: {
    TARGET_UNOWNED: '対象ディレクトリが Praxis によって作成されたことを確認できません。',
    SOURCE_CONFLICT: 'Codex マーケットプレイスの登録元を確認できません。',
    SHARED_SOURCE: 'この Codex マーケットプレイスは別のプラグインと共有されています。',
    PI_UNAVAILABLE: 'Pi CLI が見つかりません。',
    PI_COMMAND_FAILED: 'Pi コマンドが失敗しました。',
    PI_CAPABILITY_UNAVAILABLE:
      '--no-approve によるユーザーパッケージ管理に対応した Pi CLI が必要です。',
    CODEX_UNAVAILABLE: 'Codex CLI が見つかりません。',
    CODEX_CAPABILITY_UNAVAILABLE: '必要な Codex CLI の機能を確認できません。',
    INVALID_PACKAGE_VERSION: 'インストール予定のパッケージバージョンを取得できません。',
    PACKAGE_RESOURCE_MISSING: 'パッケージに必要なリソースがありません。',
    PACKAGE_RESOURCE_UNREADABLE: 'パッケージの必要なリソースを読み込めません。',
    INVALID_PLUGIN_REFERENCE: 'パッケージのリソースに無効な参照があります。',
    INSTALL_PREVIEW_CHANGED: '確認後にインストール状態が変わりました。もう一度実行してください。',
    INVALID_HOST_RESPONSE: 'Codex CLI から想定外の応答が返されました。',
    CODEX_COMMAND_FAILED: 'Codex コマンドの実行に失敗しました。',
    CLAUDE_CODE_UNAVAILABLE: 'Claude Code CLI が見つかりません。',
    CLAUDE_CODE_CAPABILITY_UNAVAILABLE: '必要な Claude Code CLI の機能を確認できません。',
    CLAUDE_CODE_COMMAND_FAILED: 'Claude Code コマンドが失敗しました。',
    POLICY_DENIED: 'Codex のポリシーにより操作が拒否されました。',
  },
  failureStep: '失敗した手順',
  remainingFiles: '残っているファイル',
  remaining: {
    absent: '公開されたファイルはありません',
    previous: '以前のファイルは保持されています',
    retained: '他のスコープ用にプラグインファイルを保持',
    pending: 'ファイルは配置済み、Codex への登録は保留中です',
    attached: 'ファイルの配置と Codex への登録が完了しています',
    unverified: 'ファイルを確認できません',
  },
  recovery: {
    'retry-install': 'インストールをもう一度実行してください。',
    'retry-uninstall': 'アンインストールをもう一度実行してください。',
    'inspect-target': '対象ディレクトリと登録元を確認してから再試行してください。',
    'restore-backup': 'バックアップを確認してから以前のインストールを復元してください。',
  },
};

export const CLI_MESSAGES: Readonly<Record<Language, CliMessages>> = {
  zh: CHINESE,
  ja: JAPANESE,
  en: ENGLISH,
};

export function defaultLanguage(): Language {
  const locale =
    process.env.LC_ALL ||
    process.env.LC_MESSAGES ||
    process.env.LANG ||
    Intl.DateTimeFormat().resolvedOptions().locale;
  const [language] = locale.toLowerCase().split(/[-_.@]/);
  if (language === 'zh' || language === 'ja') {
    return language;
  }
  return 'en';
}

/** Localize the same installation flow for its explicitly selected host. */
export function messagesForClient(language: Language, client: ClientId): CliMessages {
  const base = CLI_MESSAGES[language];
  if (client === 'codex') return base;
  const replaceHost = (value: unknown): unknown => {
    if (typeof value === 'string')
      return value
        .replaceAll('Codex', clientNames[client])
        .replaceAll('--client codex', '--client ' + client);
    if (typeof value !== 'object' || value === null) return value;
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaceHost(item)]));
  };
  const messages = { ...(replaceHost(base) as CliMessages), input: base.input };
  if (client === 'pi') {
    const labels = piLabels[language];
    messages.status.hookState = labels.reminder;
    messages.status.hookFiles = labels.extension;
    messages.status.hookCoverage.unknown = labels.unknown;
    messages.status.hookCoverage.disabled = labels.disabled;
    messages.status.hostVersion = labels.version;
    messages.status.explicitSkills = labels.skills;
    messages.hostStates.enabled = labels.registered;
    messages.hostStates.registered = labels.missingPackage;
    messages.hostStates.unregistered = labels.absent;
    messages.hostStates['source-conflict'] = labels.conflict;
    messages.issues.SOURCE_CONFLICT = labels.conflict;
    messages.removeMarketplace = labels.remove;
  }
  return messages;
}

const piLabels = {
  en: {
    reminder: 'Pi reminder policy (user package)',
    conflict: 'Pi package registration or ownership could not be verified.',
    extension: 'Extension files',
    unknown:
      'Reload Pi and check the extension in pi config. Session flags and resource filters can disable it.',
    disabled: 'The user package settings disable the Praxis extension.',
    version: 'Registered package version (local manifest)',
    skills: 'Pi skill commands',
    registered: 'Package registered (user scope)',
    missingPackage: 'Registered package missing',
    absent: 'Package not registered',
    remove: 'Remove the dedicated Pi package directory.',
  },
  zh: {
    reminder: 'Pi 自动提醒（用户包配置）',
    conflict: '无法核实 Pi 包的登记或归属。',
    extension: '扩展文件',
    unknown: '请重新加载 Pi 并在 pi config 中核对扩展。会话参数和资源过滤设置可禁用扩展。',
    disabled: '用户包设置已禁用 Praxis 扩展。',
    version: '登记包版本（本地清单）',
    skills: 'Pi 技能命令',
    registered: '已登记用户包',
    missingPackage: '已登记的包缺失',
    absent: '包未登记',
    remove: '移除专用 Pi 包目录。',
  },
  ja: {
    reminder: 'Pi リマインダー（ユーザーパッケージ設定）',
    conflict: 'Pi パッケージの登録状態または所有元を確認できません。',
    extension: '拡張ファイル',
    unknown:
      'Pi を再読み込みし、pi config で拡張を確認してください。セッション引数やフィルターで無効にできます。',
    disabled: 'ユーザーパッケージ設定で Praxis 拡張が無効になっています。',
    version: '登録パッケージのバージョン（ローカル）',
    skills: 'Pi スキルコマンド',
    registered: 'ユーザーパッケージ登録済み',
    missingPackage: '登録パッケージが見つかりません',
    absent: 'パッケージ未登録',
    remove: 'Pi 専用パッケージディレクトリを削除します。',
  },
} satisfies Record<Language, Record<string, string>>;
