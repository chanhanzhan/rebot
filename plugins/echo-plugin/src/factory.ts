/**
 * Echo 插件工厂
 * 负责创建和配置 Echo 插件实例
 */

import {
  PluginConfig,
  PluginContext,
  BasePlugin
} from '../../../src/core/type';
import { AbstractPluginFactory } from '../../../src/plugin/base';
import { EchoPlugin } from './plugin';

/**
 * Echo 插件工厂实现
 */
export class EchoPluginFactory extends AbstractPluginFactory {
  /**
   * 创建 Echo 插件实例
   */
  async create(config: PluginConfig, context: PluginContext): Promise<BasePlugin> {
    return new EchoPlugin(config, context);
  }

  /**
   * 获取插件类型
   */
  getType(): string {
    return 'echo';
  }

  /**
   * 获取默认配置
   */
  getDefaultConfig(): Partial<PluginConfig> {
    return {
      ...super.getDefaultConfig(),
      settings: {
        prefix: 'Echo: ',
        commands: ['echo', 'repeat'],
        enableTextEcho: true,
        enableCommandEcho: true
      }
    };
  }

  /**
   * 获取配置模式
   */
  getConfigSchema(): any {
    return {
      ...super.getConfigSchema(),
      properties: {
        ...super.getConfigSchema().properties,
        settings: {
          type: 'object',
          properties: {
            prefix: {
              type: 'string',
              description: '回声消息前缀',
              default: 'Echo: '
            },
            commands: {
              type: 'array',
              items: { type: 'string' },
              description: '支持的命令列表',
              default: ['echo', 'repeat']
            },
            enableTextEcho: {
              type: 'boolean',
              description: '是否启用文本消息回声',
              default: true
            },
            enableCommandEcho: {
              type: 'boolean',
              description: '是否启用命令回声',
              default: true
            }
          }
        }
      }
    };
  }

  /**
   * 验证特定配置
   */
  protected validateSpecificConfig(config: PluginConfig): boolean {
    const { settings } = config;

    // 验证前缀
    if (settings.prefix && typeof settings.prefix !== 'string') {
      return false;
    }

    // 验证命令列表
    if (settings.commands && !Array.isArray(settings.commands)) {
      return false;
    }

    // 验证布尔选项
    if (settings.enableTextEcho !== undefined && typeof settings.enableTextEcho !== 'boolean') {
      return false;
    }

    if (settings.enableCommandEcho !== undefined && typeof settings.enableCommandEcho !== 'boolean') {
      return false;
    }

    return true;
  }
}