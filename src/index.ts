#!/usr/bin/env node

import { input, select, confirm } from '@inquirer/prompts';

async function main(): Promise<void> {
  const name = await input({
    message: '请输入项目名称：',
    default: 'my-project',
    validate: (value) => {
      return value.trim().length > 0 || '项目名称不能为空';
    },
  });

  const template = await select({
    message: '请选择项目模板：',
    choices: [
      { name: 'TypeScript', value: 'typescript' },
      { name: 'React', value: 'react' },
      { name: 'Node.js', value: 'node' },
    ],
  });

  const confirmed = await confirm({
    message: '确认创建项目吗？',
    default: true,
  });

  if (!confirmed) {
    console.log('操作已取消');
    return;
  }

  console.log('项目配置：', {
    name,
    template,
  });
}

main().catch((error: unknown) => {
  if (error instanceof Error && error.name === 'ExitPromptError') {
    process.exitCode = 130;
    return;
  }

  console.error(error);
  process.exitCode = 1;
});

