/**
 * 控制台适配器模块主入口
 * 提供控制台交互功能的适配器实现
 */

import {
  AdapterModule,
  AdapterModuleInfo,
  AdapterFactory,
  AdapterConfig,
  BaseAdapter,
  Logger,
  EventBus
} from '../../core/type';
import { ConsoleAdapterFactory } from './src/factory';

/**
 * 控制台适配器模块信息
 */
const moduleInfo: AdapterModuleInfo = {
  name: 'console',
  version: '1.0.0',
  description: '控制台交互适配器，支持命令行输入输出',
  author: 'Bot Framework Team',
  homepage: 'https://github.com/bot-framework/console-adapter',
  dependencies: [],
  supportedFeatures: [
    'text-input',
    'text-output',
    'command-parsing',
    'interactive-mode',
    'history-support'
  ]
};

/**
 * 控制台适配器模块
 */
const consoleAdapterModule: AdapterModule = {
  info: moduleInfo,
  factory: new ConsoleAdapterFactory(),
  utils: {
    // 可以导出一些工具函数供其他模块使用
    formatMessage: (message: string) => `[Console] ${message}`,
    parseCommand: (input: string) => {
      const parts = input.trim().split(/\s+/);
      return {
        command: parts[0],
        args: parts.slice(1)
      };
    }
  },
  types: {
    // 可以导出一些类型定义
    ConsoleMessage: 'ConsoleMessage',
    ConsoleCommand: 'ConsoleCommand'
  }
};

export default consoleAdapterModule;