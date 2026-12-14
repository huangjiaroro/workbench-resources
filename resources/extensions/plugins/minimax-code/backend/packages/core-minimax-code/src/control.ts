import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { EngineControl } from '../../core-sdk/src/engine-control.ts';
import { miniMaxDataDirectory, miniMaxNeedsLogin, probeMiniMaxModels } from './index.ts';

export const miniMaxCodeControl: EngineControl = {
  command: () =>
    process.env.MINIMAX_CODE_CLI ??
    (process.platform === 'win32'
      ? 'mcode.exe'
      : ([
          '/opt/homebrew/bin/mcode',
          '/usr/local/bin/mcode',
          join(homedir(), '.minimax-code/bin/mcode'),
          join(homedir(), '.local/bin/mcode'),
        ].find(existsSync) ?? 'mcode')),
  metadataEnvironment: { DISABLE_AUTOUPDATER: '1', DISABLE_UPDATES: '1' },
  authenticationSource: 'isolated',
  selectionIssue: ({ accessMode, clientRevision }) =>
    accessMode !== 'full-access'
      ? {
          code: 'engine_access_unsupported',
          message: 'MiniMax Code 预览不支持工作台受限执行，请先在引擎设置中明确选择完全访问。',
        }
      : clientRevision === 'missing'
        ? { code: 'engine_client_missing', message: '请先在引擎设置中指定本机 mcode 客户端。' }
        : undefined,
  login: ({ command, runtimeRoot }) => ({
    kind: 'command',
    command,
    args: ['login'],
    env: { MINIMAX_DATA_DIR: miniMaxDataDirectory(join(runtimeRoot, 'minimax-code')) },
  }),
  async probe({ command, runtimeRoot, signal, previous }) {
    try {
      const models = await probeMiniMaxModels(command, join(runtimeRoot, 'minimax-code'), signal);
      return {
        models,
        modelsDetail: models.length
          ? '来自 MiniMax Code ACP；实际账号权限由模型回合验证。'
          : 'CLI 未返回可用模型，仍可选用引擎默认模型。',
        authentication:
          previous.authentication === 'checking'
            ? { status: 'unknown', detail: 'ACP 会话已建立；完成实际模型回合后才标为已认证。' }
            : undefined,
      };
    } catch (error) {
      const needsAuth = miniMaxNeedsLogin(error);
      return {
        authentication: needsAuth
          ? { status: 'unauthenticated', detail: '请用工作台的登录入口登录 MiniMax Code 独立资料目录。' }
          : undefined,
        error: needsAuth ? 'MiniMax Code 需要登录。' : 'MiniMax ACP 探测未成功，请检查 CLI 版本和路径。',
      };
    }
  },
};
