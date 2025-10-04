/**
 * 控制台适配器配置管理
 */

import { ConsoleAdapterConfig, ConsoleAdapterSettings } from './types';
import { AdapterUtils } from '../base';

/**
 * 默认控制台适配器配置
 */
export const DEFAULT_CONSOLE_CONFIG: Partial<ConsoleAdapterSettings> = {
  prompt: '> ',
  enableColors: true,
  enableHistory: true,
  historySize: 100,
  commandPrefix: '/',
  exitCommands: ['exit', 'quit', 'q'],
  welcomeMessage: '欢迎使用机器人框架控制台！输入消息或命令开始交互。',
  showTimestamp: true,
  timestampFormat: 'HH:mm:ss',
  enableAutoComplete: true,
  autoCompleteCommands: ['help', 'status', 'history', 'clear', 'exit'],
  autoReconnect: false,
  reconnectInterval: 5000,
  maxReconnectAttempts: 3,
  heartbeatInterval: 0,
  timeout: 10000
};

/**
 * 控制台适配器配置验证器
 */
export class ConsoleConfigValidator {
  /**
   * 验证完整配置
   */
  static validate(config: ConsoleAdapterConfig): boolean {
    if (!config.id || !config.type || config.type !== 'console') {
      return false;
    }

    if (typeof config.enabled !== 'boolean') {
      return false;
    }

    return this.validateSettings(config.settings);
  }

  /**
   * 验证设置部分
   */
  static validateSettings(settings: ConsoleAdapterSettings): boolean {
    // 验证历史记录大小
    if (settings.historySize !== undefined) {
      if (typeof settings.historySize !== 'number' ||
          settings.historySize < 0 ||
          settings.historySize > 10000) {
        return false;
      }
    }

    // 验证命令前缀
    if (settings.commandPrefix !== undefined) {
      if (typeof settings.commandPrefix !== 'string' ||
          settings.commandPrefix.length === 0 ||
          settings.commandPrefix.length > 5) {
        return false;
      }
    }

    // 验证退出命令
    if (settings.exitCommands !== undefined) {
      if (!Array.isArray(settings.exitCommands) ||
          settings.exitCommands.some(cmd => typeof cmd !== 'string')) {
        return false;
      }
    }

    // 验证自动完成命令
    if (settings.autoCompleteCommands !== undefined) {
      if (!Array.isArray(settings.autoCompleteCommands) ||
          settings.autoCompleteCommands.some(cmd => typeof cmd !== 'string')) {
        return false;
      }
    }

    // 验证重连间隔
    if (settings.reconnectInterval !== undefined) {
      if (typeof settings.reconnectInterval !== 'number' ||
          settings.reconnectInterval < 1000) {
        return false;
      }
    }

    // 验证最大重连次数
    if (settings.maxReconnectAttempts !== undefined) {
      if (typeof settings.maxReconnectAttempts !== 'number' ||
          settings.maxReconnectAttempts < 0) {
        return false;
      }
    }

    return true;
  }

  /**
   * 获取验证错误信息
   */
  static getValidationErrors(config: ConsoleAdapterConfig): string[] {
    const errors: string[] = [];

    if (!config.id) {
      errors.push('适配器ID不能为空');
    }

    if (!config.type || config.type !== 'console') {
      errors.push('适配器类型必须为 "console"');
    }

    if (typeof config.enabled !== 'boolean') {
      errors.push('enabled 必须为布尔值');
    }

    const settingsErrors = this.getSettingsValidationErrors(config.settings);
    errors.push(...settingsErrors);

    return errors;
  }

  /**
   * 获取设置验证错误信息
   */
  static getSettingsValidationErrors(settings: ConsoleAdapterSettings): string[] {
    const errors: string[] = [];

    if (settings.historySize !== undefined) {
      if (typeof settings.historySize !== 'number') {
        errors.push('historySize 必须为数字');
      } else if (settings.historySize < 0 || settings.historySize > 10000) {
        errors.push('historySize 必须在 0-10000 之间');
      }
    }

    if (settings.commandPrefix !== undefined) {
      if (typeof settings.commandPrefix !== 'string') {
        errors.push('commandPrefix 必须为字符串');
      } else if (settings.commandPrefix.length === 0) {
        errors.push('commandPrefix 不能为空字符串');
      } else if (settings.commandPrefix.length > 5) {
        errors.push('commandPrefix 长度不能超过 5 个字符');
      }
    }

    if (settings.exitCommands !== undefined) {
      if (!Array.isArray(settings.exitCommands)) {
        errors.push('exitCommands 必须为字符串数组');
      } else if (settings.exitCommands.some(cmd => typeof cmd !== 'string')) {
        errors.push('exitCommands 中的所有元素必须为字符串');
      }
    }

    if (settings.autoCompleteCommands !== undefined) {
      if (!Array.isArray(settings.autoCompleteCommands)) {
        errors.push('autoCompleteCommands 必须为字符串数组');
      } else if (settings.autoCompleteCommands.some(cmd => typeof cmd !== 'string')) {
        errors.push('autoCompleteCommands 中的所有元素必须为字符串');
      }
    }

    if (settings.reconnectInterval !== undefined) {
      if (typeof settings.reconnectInterval !== 'number') {
        errors.push('reconnectInterval 必须为数字');
      } else if (settings.reconnectInterval < 1000) {
        errors.push('reconnectInterval 不能小于 1000 毫秒');
      }
    }

    if (settings.maxReconnectAttempts !== undefined) {
      if (typeof settings.maxReconnectAttempts !== 'number') {
        errors.push('maxReconnectAttempts 必须为数字');
      } else if (settings.maxReconnectAttempts < 0) {
        errors.push('maxReconnectAttempts 不能为负数');
      }
    }

    return errors;
  }
}

/**
 * 控制台适配器配置构建器
 */
export class ConsoleConfigBuilder {
  private config: Partial<ConsoleAdapterConfig> = {
    type: 'console',
    enabled: true,
    settings: { ...DEFAULT_CONSOLE_CONFIG }
  };

  /**
   * 设置适配器ID
   */
  setId(id: string): this {
    this.config.id = id;
    return this;
  }

  /**
   * 设置是否启用
   */
  setEnabled(enabled: boolean): this {
    this.config.enabled = enabled;
    return this;
  }

  /**
   * 设置提示符
   */
  setPrompt(prompt: string): this {
    this.config.settings!.prompt = prompt;
    return this;
  }

  /**
   * 设置是否启用颜色
   */
  setEnableColors(enable: boolean): this {
    this.config.settings!.enableColors = enable;
    return this;
  }

  /**
   * 设置是否启用历史记录
   */
  setEnableHistory(enable: boolean): this {
    this.config.settings!.enableHistory = enable;
    return this;
  }

  /**
   * 设置历史记录大小
   */
  setHistorySize(size: number): this {
    this.config.settings!.historySize = size;
    return this;
  }

  /**
   * 设置命令前缀
   */
  setCommandPrefix(prefix: string): this {
    this.config.settings!.commandPrefix = prefix;
    return this;
  }

  /**
   * 设置退出命令
   */
  setExitCommands(commands: string[]): this {
    this.config.settings!.exitCommands = commands;
    return this;
  }

  /**
   * 设置欢迎消息
   */
  setWelcomeMessage(message: string): this {
    this.config.settings!.welcomeMessage = message;
    return this;
  }

  /**
   * 设置是否显示时间戳
   */
  setShowTimestamp(show: boolean): this {
    this.config.settings!.showTimestamp = show;
    return this;
  }

  /**
   * 设置时间戳格式
   */
  setTimestampFormat(format: string): this {
    this.config.settings!.timestampFormat = format;
    return this;
  }

  /**
   * 设置是否启用自动完成
   */
  setEnableAutoComplete(enable: boolean): this {
    this.config.settings!.enableAutoComplete = enable;
    return this;
  }

  /**
   * 设置自动完成命令
   */
  setAutoCompleteCommands(commands: string[]): this {
    this.config.settings!.autoCompleteCommands = commands;
    return this;
  }

  /**
   * 合并设置
   */
  mergeSettings(settings: Partial<ConsoleAdapterSettings>): this {
    this.config.settings = { ...this.config.settings, ...settings };
    return this;
  }

  /**
   * 构建配置
   */
  build(): ConsoleAdapterConfig {
    if (!this.config.id) {
      throw new Error('适配器ID不能为空');
    }

    const finalConfig = this.config as ConsoleAdapterConfig;

    // 验证配置
    if (!ConsoleConfigValidator.validate(finalConfig)) {
      const errors = ConsoleConfigValidator.getValidationErrors(finalConfig);
      throw new Error(`配置验证失败: ${errors.join(', ')}`);
    }

    return finalConfig;
  }

  /**
   * 从现有配置创建构建器
   */
  static fromConfig(config: ConsoleAdapterConfig): ConsoleConfigBuilder {
    const builder = new ConsoleConfigBuilder();
    builder.config = { ...config };
    return builder;
  }

  /**
   * 创建默认配置
   */
  static createDefault(id: string): ConsoleAdapterConfig {
    return new ConsoleConfigBuilder()
      .setId(id)
      .build();
  }
}

/**
 * 控制台适配器配置工具
 */
export class ConsoleConfigUtils {
  /**
   * 合并配置
   */
  static mergeConfigs(
    defaultConfig: Partial<ConsoleAdapterConfig>,
    userConfig: Partial<ConsoleAdapterConfig>
  ): ConsoleAdapterConfig {
    return AdapterUtils.mergeConfig(defaultConfig, userConfig) as ConsoleAdapterConfig;
  }

  /**
   * 获取配置JSON Schema
   */
  static getConfigSchema(): any {
    return {
      type: 'object',
      properties: {
        id: { type: 'string', minLength: 1 },
        type: { type: 'string', enum: ['console'] },
        enabled: { type: 'boolean' },
        settings: {
          type: 'object',
          properties: {
            prompt: { type: 'string', default: '> ' },
            enableColors: { type: 'boolean', default: true },
            enableHistory: { type: 'boolean', default: true },
            historySize: { type: 'number', minimum: 0, maximum: 10000, default: 100 },
            commandPrefix: { type: 'string', minLength: 1, maxLength: 5, default: '/' },
            exitCommands: {
              type: 'array',
              items: { type: 'string' },
              default: ['exit', 'quit', 'q']
            },
            welcomeMessage: { type: 'string' },
            showTimestamp: { type: 'boolean', default: true },
            timestampFormat: { type: 'string', default: 'HH:mm:ss' },
            enableAutoComplete: { type: 'boolean', default: true },
            autoCompleteCommands: {
              type: 'array',
              items: { type: 'string' },
              default: ['help', 'status', 'history', 'clear', 'exit']
            },
            autoReconnect: { type: 'boolean', default: false },
            reconnectInterval: { type: 'number', minimum: 1000, default: 5000 },
            maxReconnectAttempts: { type: 'number', minimum: 0, default: 3 },
            heartbeatInterval: { type: 'number', minimum: 0, default: 0 },
            timeout: { type: 'number', minimum: 1000, default: 10000 }
          }
        }
      },
      required: ['id', 'type', 'enabled', 'settings']
    };
  }
}

export default {
  DEFAULT_CONSOLE_CONFIG,
  ConsoleConfigValidator,
  ConsoleConfigBuilder,
  ConsoleConfigUtils
};