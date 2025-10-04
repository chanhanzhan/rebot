/**
 * Echo 插件主入口
 * 简单的回声插件，重复用户输入
 */

import { EchoPlugin } from './src/plugin';
import { EchoPluginFactory } from './src/factory';
import { PluginModule, PluginModuleInfo } from '../../src/plugin/loader';

/**
 * 插件模块信息
 */
const moduleInfo: PluginModuleInfo = {
  name: 'echo',
  version: '1.0.0',
  description: '回声插件，重复用户的输入内容',
  author: 'Bot Framework Team',
  homepage: 'https://github.com/bot-framework/echo-plugin',
  dependencies: [],
  supportedFeatures: [
    'message-handling',
    'command-handling',
    'text-processing'
  ]
};

/**
 * Echo 插件模块
 */
const echoPluginModule: PluginModule = {
  info: moduleInfo,
  factory: new EchoPluginFactory(),
  utils: {
    EchoPlugin,
    EchoPluginFactory
  },
  types: {
    // 导出类型定义
  }
};

export default echoPluginModule;
export { EchoPlugin, EchoPluginFactory, moduleInfo };