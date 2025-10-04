/**
 * 控制台适配器工厂
 * 负责创建和配置控制台适配器实例
 */

import {
  AdapterConfig,
  BaseAdapter,
  Logger,
  EventBus,
  DataScopeManager
} from '../../../core/type';
import { AbstractAdapterFactory } from '../../base';
import { ConsoleAdapter } from './adapter';

/**
 * 控制台适配器工厂实现
 */
export class ConsoleAdapterFactory extends AbstractAdapterFactory {
  /**
   * 创建控制台适配器实例
   */
  async create(config: AdapterConfig, logger: Logger, eventBus?: EventBus, dataScopeManager?: DataScopeManager): Promise<BaseAdapter> {
    return new ConsoleAdapter(config.id, config.type, config, logger, eventBus, dataScopeManager);
  }

  /**
   * 获取适配器类型
   */
  getType(): string {
    return 'console';
  }

  /**
   * 获取默认配置
   */
  getDefaultConfig(): Partial<AdapterConfig> {
    return {
      ...super.getDefaultConfig(),
      settings: {
        prompt: '> ',
        welcomeMessage: '欢迎使用控制台适配器！输入 /help 查看帮助。',
        exitCommands: ['exit', 'quit', 'q'],
        historySize: 100,
        autoComplete: true,
        colorOutput: true,
        timestampFormat: 'HH:mm:ss',
        showTimestamp: true,
        encoding: 'utf8'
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
            prompt: {
              type: 'string',
              description: '命令提示符',
              default: '> '
            },
            welcomeMessage: {
              type: 'string',
              description: '欢迎消息',
              default: '欢迎使用控制台适配器！'
            },
            exitCommands: {
              type: 'array',
              items: { type: 'string' },
              description: '退出命令列表',
              default: ['exit', 'quit', 'q']
            },
            historySize: {
              type: 'number',
              description: '历史记录大小',
              default: 100,
              minimum: 0,
              maximum: 1000
            },
            autoComplete: {
              type: 'boolean',
              description: '是否启用自动补全',
              default: true
            },
            colorOutput: {
              type: 'boolean',
              description: '是否启用彩色输出',
              default: true
            },
            timestampFormat: {
              type: 'string',
              description: '时间戳格式',
              default: 'HH:mm:ss'
            },
            showTimestamp: {
              type: 'boolean',
              description: '是否显示时间戳',
              default: true
            },
            encoding: {
              type: 'string',
              description: '字符编码',
              default: 'utf8',
              enum: ['utf8', 'ascii', 'latin1']
            }
          }
        }
      }
    };
  }

  /**
   * 验证特定配置
   */
  protected validateSpecificConfig(config: AdapterConfig): boolean {
    const { settings } = config;

    // 验证基本设置
    if (settings.prompt && typeof settings.prompt !== 'string') {
      return false;
    }

    if (settings.historySize && (typeof settings.historySize !== 'number' || settings.historySize < 0)) {
      return false;
    }

    if (settings.exitCommands && !Array.isArray(settings.exitCommands)) {
      return false;
    }

    if (settings.encoding && !['utf8', 'ascii', 'latin1'].includes(settings.encoding)) {
      return false;
    }

    return true;
  }
}