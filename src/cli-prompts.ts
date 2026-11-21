import { confirm, select } from '@inquirer/prompts';

import type { CliMessages, Language } from './cli-messages.js';

export function selectLanguage(initialLanguage: Language): Promise<Language | 'cancel'> {
  return select<Language | 'cancel'>({
    message: '语言 / 言語 / Language',
    choices: [
      { name: '中文', value: 'zh' },
      { name: '日本語', value: 'ja' },
      { name: 'English', value: 'en' },
      { name: '取消 / キャンセル / Cancel', value: 'cancel' },
    ],
    default: initialLanguage,
  });
}

export function confirmOperation(message: string, messages: CliMessages): Promise<boolean> {
  return confirm({
    message,
    default: false,
    theme: {
      keywords: { yes: messages.yes, no: messages.no, error: () => messages.confirmAnswer },
    },
  });
}
