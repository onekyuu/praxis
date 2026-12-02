import { fileURLToPath } from 'node:url';

const skill = (name: string) =>
  fileURLToPath(new URL('../skills/' + name + '/SKILL.md', import.meta.url));

const additionalContext = [
  `源码实现：实际写入者在首次可能创建或修改目标模块的操作前，按 ${skill('source-guidance')} 读完适用正文，并核对本地配置及调用位置。运行会写源码的脚手架、生成器或 shell 命令都算写入。`,
  '委派时把正文和项目依据交给子 Agent，或把入口的绝对路径交给它，让它先自行读完并核实。仅有链接时需要补读。',
  `交付前按 ${skill('source-review')} 审查本次最终差异（含新增文件），修正本次引入的明确违规，再对照原发现复查修正后的差异。`,
  '单独索取指导或只读审查时在会话直接交付，保持工作区只读。其他请求按用户原意处理。',
].join('\n');

console.log(
  JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext } }),
);
