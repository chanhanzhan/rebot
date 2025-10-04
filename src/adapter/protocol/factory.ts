/**
 * 协议层工厂管理器
 * 统一管理所有协议层的创建和配置验证
 */

import { Logger } from '../../core/type';
import {
  Protocol,
  ProtocolType,
  ProtocolConfig,
  ProtocolFactory
} from '../abstract/protocol';
import { JsonProtocol, JsonProtocolFactory } from './json-protocol';
import { OneBotProtocol, OneBotProtocolFactory } from './onebot-protocol';

/**
 * 协议层工厂注册表
 */
class ProtocolFactoryRegistry {
  private factories = new Map<ProtocolType, ProtocolFactory>();

  constructor() {
    this.registerDefaultFactories();
  }

  /**
   * 注册默认工厂
   */
  private registerDefaultFactories(): void {
    // 注册JSON协议工厂
    this.register(ProtocolType.JSON, {
      create: JsonProtocolFactory.create.bind(JsonProtocolFactory),
      getSupportedTypes: JsonProtocolFactory.getSupportedTypes.bind(JsonProtocolFactory),
      validateConfig: JsonProtocolFactory.validateConfig.bind(JsonProtocolFactory)
    });

    // 注册OneBot v11协议工厂
    this.register(ProtocolType.ONEBOT_V11, {
      create: OneBotProtocolFactory.create.bind(OneBotProtocolFactory),
      getSupportedTypes: OneBotProtocolFactory.getSupportedTypes.bind(OneBotProtocolFactory),
      validateConfig: OneBotProtocolFactory.validateConfig.bind(OneBotProtocolFactory)
    });

    // 注册OneBot v12协议工厂
    this.register(ProtocolType.ONEBOT_V12, {
      create: OneBotProtocolFactory.create.bind(OneBotProtocolFactory),
      getSupportedTypes: OneBotProtocolFactory.getSupportedTypes.bind(OneBotProtocolFactory),
      validateConfig: OneBotProtocolFactory.validateConfig.bind(OneBotProtocolFactory)
    });
  }

  /**
   * 注册协议层工厂
   */
  register(type: ProtocolType, factory: ProtocolFactory): void {
    this.factories.set(type, factory);
  }

  /**
   * 取消注册协议层工厂
   */
  unregister(type: ProtocolType): boolean {
    return this.factories.delete(type);
  }

  /**
   * 获取协议层工厂
   */
  getFactory(type: ProtocolType): ProtocolFactory | undefined {
    return this.factories.get(type);
  }

  /**
   * 获取所有支持的协议层类型
   */
  getSupportedTypes(): ProtocolType[] {
    const types = new Set<ProtocolType>();
    for (const factory of this.factories.values()) {
      factory.getSupportedTypes().forEach(type => types.add(type));
    }
    return Array.from(types);
  }

  /**
   * 检查是否支持指定类型
   */
  isSupported(type: ProtocolType): boolean {
    return this.factories.has(type);
  }

  /**
   * 验证协议层配置
   */
  validateConfig(config: ProtocolConfig): boolean {
    const factory = this.getFactory(config.type);
    if (!factory) {
      return false;
    }
    return factory.validateConfig(config);
  }

  /**
   * 创建协议层实例
   */
  async create(config: ProtocolConfig, logger: Logger): Promise<Protocol> {
    const factory = this.getFactory(config.type);
    if (!factory) {
      throw new Error(`不支持的协议层类型: ${config.type}`);
    }

    if (!factory.validateConfig(config)) {
      throw new Error(`协议层配置验证失败: ${config.type}`);
    }

    return await factory.create(config, logger);
  }
}

/**
 * 全局协议层工厂注册表实例
 */
export const protocolFactoryRegistry = new ProtocolFactoryRegistry();

/**
 * 协议层工厂管理器
 */
export class ProtocolFactoryManager {
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger.child('protocol-factory');
  }

  /**
   * 创建协议层实例
   */
  async createProtocol(config: ProtocolConfig): Promise<Protocol> {
    try {
      this.logger.info('创建协议层实例', { type: config.type });

      if (!protocolFactoryRegistry.isSupported(config.type)) {
        throw new Error(`不支持的协议层类型: ${config.type}`);
      }

      const protocol = await protocolFactoryRegistry.create(config, this.logger);

      this.logger.info('协议层实例创建成功', {
        type: config.type,
        version: config.version
      });

      return protocol;

    } catch (error) {
      this.logger.error('创建协议层实例失败', error as Error, { type: config.type });
      throw error;
    }
  }

  /**
   * 验证协议层配置
   */
  validateConfig(config: ProtocolConfig): boolean {
    try {
      return protocolFactoryRegistry.validateConfig(config);
    } catch (error) {
      this.logger.error('验证协议层配置失败', error as Error, { type: config.type });
      return false;
    }
  }

  /**
   * 获取支持的协议层类型
   */
  getSupportedTypes(): ProtocolType[] {
    return protocolFactoryRegistry.getSupportedTypes();
  }

  /**
   * 注册自定义协议层工厂
   */
  registerFactory(type: ProtocolType, factory: ProtocolFactory): void {
    this.logger.info('注册协议层工厂', { type });
    protocolFactoryRegistry.register(type, factory);
  }

  /**
   * 取消注册协议层工厂
   */
  unregisterFactory(type: ProtocolType): boolean {
    this.logger.info('取消注册协议层工厂', { type });
    return protocolFactoryRegistry.unregister(type);
  }
}

/**
 * 协议层工具函数
 */
export class ProtocolUtils {
  /**
   * 根据协议名称推断协议类型
   */
  static inferProtocolType(protocolName: string): ProtocolType {
    const name = protocolName.toLowerCase();

    if (name.includes('onebot')) {
      if (name.includes('v12') || name.includes('12')) {
        return ProtocolType.ONEBOT_V12;
      } else {
        return ProtocolType.ONEBOT_V11;
      }
    } else if (name.includes('json')) {
      return ProtocolType.JSON;
    } else if (name.includes('telegram')) {
      return ProtocolType.TELEGRAM;
    } else if (name.includes('raw')) {
      return ProtocolType.RAW;
    } else {
      throw new Error(`无法推断协议类型: ${protocolName}`);
    }
  }

  /**
   * 生成默认协议配置
   */
  static generateDefaultConfig(type: ProtocolType): Partial<ProtocolConfig> {
    switch (type) {
      case ProtocolType.JSON:
        return {
          type: ProtocolType.JSON,
          encoding: 'utf8',
          messageFormat: {
            timestampField: 'timestamp',
            typeField: 'type',
            contentField: 'content',
            userIdField: 'userId',
            metadataField: 'metadata'
          },
          validation: {
            strict: false,
            requiredFields: ['type', 'content'],
            maxMessageSize: 1024 * 1024 // 1MB
          },
          transformation: {
            camelCase: false,
            snakeCase: false
          }
        };

      case ProtocolType.ONEBOT_V11:
        return {
          type: ProtocolType.ONEBOT_V11,
          version: 'v11',
          encoding: 'utf8',
          botInfo: {
            selfId: 'bot',
            nickname: 'Bot',
            platform: 'unknown'
          },
          features: {
            enableHeartbeat: true,
            heartbeatInterval: 30000,
            enableEcho: true,
            enableRetcode: true
          },
          messageSegments: {
            enableCQ: true,
            enableArrayFormat: true
          }
        };

      case ProtocolType.ONEBOT_V12:
        return {
          type: ProtocolType.ONEBOT_V12,
          version: 'v12',
          encoding: 'utf8',
          botInfo: {
            selfId: 'bot',
            nickname: 'Bot',
            platform: 'unknown'
          },
          features: {
            enableHeartbeat: true,
            heartbeatInterval: 30000,
            enableEcho: true,
            enableRetcode: true
          },
          messageSegments: {
            enableCQ: false,
            enableArrayFormat: true
          }
        };

      case ProtocolType.RAW:
        return {
          type: ProtocolType.RAW,
          encoding: 'utf8'
        };

      case ProtocolType.TELEGRAM:
        return {
          type: ProtocolType.TELEGRAM,
          encoding: 'utf8',
          botInfo: {
            selfId: 'telegram_bot'
          }
        };

      default:
        throw new Error(`不支持的协议类型: ${type}`);
    }
  }

  /**
   * 验证协议兼容性
   */
  static checkCompatibility(protocolType: ProtocolType, transportType: string): boolean {
    // 定义协议和传输层的兼容性矩阵
    const compatibilityMatrix: Record<ProtocolType, string[]> = {
      [ProtocolType.RAW]: ['socket', 'http', 'websocket'],
      [ProtocolType.JSON]: ['socket', 'http', 'websocket'],
      [ProtocolType.ONEBOT_V11]: ['http', 'websocket'],
      [ProtocolType.ONEBOT_V12]: ['http', 'websocket'],
      [ProtocolType.TELEGRAM]: ['http', 'websocket'],
      [ProtocolType.CUSTOM]: ['socket', 'http', 'websocket']
    };

    const supportedTransports = compatibilityMatrix[protocolType];
    return supportedTransports ? supportedTransports.includes(transportType) : false;
  }

  /**
   * 获取协议特性描述
   */
  static getProtocolFeatures(type: ProtocolType): string[] {
    switch (type) {
      case ProtocolType.RAW:
        return ['原始数据传输', '无格式限制', '高性能'];

      case ProtocolType.JSON:
        return ['JSON格式', '结构化数据', '易于调试', '字段映射', '数据验证'];

      case ProtocolType.ONEBOT_V11:
        return ['OneBot v11标准', 'CQ码支持', '消息段数组', '事件系统', '动作API'];

      case ProtocolType.ONEBOT_V12:
        return ['OneBot v12标准', '改进的消息格式', '更好的类型系统', '扩展性'];

      case ProtocolType.TELEGRAM:
        return ['Telegram Bot API', '富媒体消息', '内联键盘', 'Webhook支持'];

      case ProtocolType.CUSTOM:
        return ['自定义协议', '灵活配置', '特定需求'];

      default:
        return ['未知协议'];
    }
  }

  /**
   * 获取推荐的传输层类型
   */
  static getRecommendedTransport(protocolType: ProtocolType): string[] {
    switch (protocolType) {
      case ProtocolType.RAW:
        return ['socket'];

      case ProtocolType.JSON:
        return ['websocket', 'http'];

      case ProtocolType.ONEBOT_V11:
      case ProtocolType.ONEBOT_V12:
        return ['websocket', 'http'];

      case ProtocolType.TELEGRAM:
        return ['http'];

      default:
        return ['http'];
    }
  }
}

export default {
  ProtocolFactoryManager,
  ProtocolUtils,
  protocolFactoryRegistry
};