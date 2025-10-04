/**
 * 传输层工厂管理器
 * 统一管理所有传输层的创建和配置验证
 */

import { Logger } from '../../core/type';
import {
  Transport,
  TransportType,
  TransportConfig,
  TransportFactory
} from '../abstract/transport';
import { SocketTransport, SocketTransportFactory } from './socket-transport';
import { HttpTransport, HttpTransportFactory } from './http-transport';

/**
 * 传输层工厂注册表
 */
class TransportFactoryRegistry {
  private factories = new Map<TransportType, TransportFactory>();

  constructor() {
    this.registerDefaultFactories();
  }

  /**
   * 注册默认工厂
   */
  private registerDefaultFactories(): void {
    // 注册Socket传输层工厂
    this.register(TransportType.SOCKET, {
      create: SocketTransportFactory.create.bind(SocketTransportFactory),
      getSupportedTypes: SocketTransportFactory.getSupportedTypes.bind(SocketTransportFactory),
      validateConfig: SocketTransportFactory.validateConfig.bind(SocketTransportFactory)
    });

    // 注册HTTP传输层工厂
    this.register(TransportType.HTTP, {
      create: HttpTransportFactory.create.bind(HttpTransportFactory),
      getSupportedTypes: HttpTransportFactory.getSupportedTypes.bind(HttpTransportFactory),
      validateConfig: HttpTransportFactory.validateConfig.bind(HttpTransportFactory)
    });

    // 注册WebSocket传输层工厂（使用HTTP工厂）
    this.register(TransportType.WEBSOCKET, {
      create: HttpTransportFactory.create.bind(HttpTransportFactory),
      getSupportedTypes: HttpTransportFactory.getSupportedTypes.bind(HttpTransportFactory),
      validateConfig: HttpTransportFactory.validateConfig.bind(HttpTransportFactory)
    });
  }

  /**
   * 注册传输层工厂
   */
  register(type: TransportType, factory: TransportFactory): void {
    this.factories.set(type, factory);
  }

  /**
   * 取消注册传输层工厂
   */
  unregister(type: TransportType): boolean {
    return this.factories.delete(type);
  }

  /**
   * 获取传输层工厂
   */
  getFactory(type: TransportType): TransportFactory | undefined {
    return this.factories.get(type);
  }

  /**
   * 获取所有支持的传输层类型
   */
  getSupportedTypes(): TransportType[] {
    const types = new Set<TransportType>();
    for (const factory of this.factories.values()) {
      factory.getSupportedTypes().forEach(type => types.add(type));
    }
    return Array.from(types);
  }

  /**
   * 检查是否支持指定类型
   */
  isSupported(type: TransportType): boolean {
    return this.factories.has(type);
  }

  /**
   * 验证传输层配置
   */
  validateConfig(config: TransportConfig): boolean {
    const factory = this.getFactory(config.type);
    if (!factory) {
      return false;
    }
    return factory.validateConfig(config);
  }

  /**
   * 创建传输层实例
   */
  async create(config: TransportConfig, logger: Logger): Promise<Transport> {
    const factory = this.getFactory(config.type);
    if (!factory) {
      throw new Error(`不支持的传输层类型: ${config.type}`);
    }

    if (!factory.validateConfig(config)) {
      throw new Error(`传输层配置验证失败: ${config.type}`);
    }

    return await factory.create(config, logger);
  }
}

/**
 * 全局传输层工厂注册表实例
 */
export const transportFactoryRegistry = new TransportFactoryRegistry();

/**
 * 传输层工厂管理器
 */
export class TransportFactoryManager {
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger.child('transport-factory');
  }

  /**
   * 创建传输层实例
   */
  async createTransport(config: TransportConfig): Promise<Transport> {
    try {
      this.logger.info('创建传输层实例', { type: config.type });

      if (!transportFactoryRegistry.isSupported(config.type)) {
        throw new Error(`不支持的传输层类型: ${config.type}`);
      }

      const transport = await transportFactoryRegistry.create(config, this.logger);

      this.logger.info('传输层实例创建成功', {
        type: config.type,
        status: transport.status
      });

      return transport;

    } catch (error) {
      this.logger.error('创建传输层实例失败', error as Error, { type: config.type });
      throw error;
    }
  }

  /**
   * 验证传输层配置
   */
  validateConfig(config: TransportConfig): boolean {
    try {
      return transportFactoryRegistry.validateConfig(config);
    } catch (error) {
      this.logger.error('验证传输层配置失败', error as Error, { type: config.type });
      return false;
    }
  }

  /**
   * 获取支持的传输层类型
   */
  getSupportedTypes(): TransportType[] {
    return transportFactoryRegistry.getSupportedTypes();
  }

  /**
   * 注册自定义传输层工厂
   */
  registerFactory(type: TransportType, factory: TransportFactory): void {
    this.logger.info('注册传输层工厂', { type });
    transportFactoryRegistry.register(type, factory);
  }

  /**
   * 取消注册传输层工厂
   */
  unregisterFactory(type: TransportType): boolean {
    this.logger.info('取消注册传输层工厂', { type });
    return transportFactoryRegistry.unregister(type);
  }
}

/**
 * 传输层工具函数
 */
export class TransportUtils {
  /**
   * 根据URL推断传输层类型
   */
  static inferTransportType(url: string): TransportType {
    if (url.startsWith('ws://') || url.startsWith('wss://')) {
      return TransportType.WEBSOCKET;
    } else if (url.startsWith('http://') || url.startsWith('https://')) {
      return TransportType.HTTP;
    } else if (url.startsWith('unix://') || url.startsWith('tcp://')) {
      return TransportType.SOCKET;
    } else {
      throw new Error(`无法推断传输层类型: ${url}`);
    }
  }

  /**
   * 解析传输层URL
   */
  static parseTransportUrl(url: string): Partial<TransportConfig> {
    const parsedUrl = new URL(url);

    switch (parsedUrl.protocol) {
      case 'ws:':
      case 'wss:':
        return {
          type: TransportType.WEBSOCKET,
          client: {
            baseUrl: url
          }
        };

      case 'http:':
      case 'https:':
        return {
          type: TransportType.HTTP,
          client: {
            baseUrl: url
          }
        };

      case 'unix:':
        return {
          type: TransportType.SOCKET,
          mode: 'unix',
          unix: {
            path: parsedUrl.pathname
          }
        };

      case 'tcp:':
        return {
          type: TransportType.SOCKET,
          mode: 'tcp',
          tcp: {
            host: parsedUrl.hostname,
            port: parseInt(parsedUrl.port) || 80
          }
        };

      default:
        throw new Error(`不支持的传输层协议: ${parsedUrl.protocol}`);
    }
  }

  /**
   * 生成默认传输层配置
   */
  static generateDefaultConfig(type: TransportType): Partial<TransportConfig> {
    switch (type) {
      case TransportType.SOCKET:
        return {
          type: TransportType.SOCKET,
          mode: 'tcp',
          tcp: {
            host: 'localhost',
            port: 8080
          },
          timeout: 30000,
          retryAttempts: 3,
          retryInterval: 5000
        };

      case TransportType.HTTP:
        return {
          type: TransportType.HTTP,
          mode: 'server',
          server: {
            host: '0.0.0.0',
            port: 8080,
            cors: {
              enabled: true,
              origin: '*',
              methods: ['GET', 'POST', 'PUT', 'DELETE'],
              headers: ['Content-Type', 'Authorization']
            }
          },
          timeout: 30000,
          retryAttempts: 3,
          retryInterval: 5000
        };

      case TransportType.WEBSOCKET:
        return {
          type: TransportType.WEBSOCKET,
          mode: 'server',
          server: {
            host: '0.0.0.0',
            port: 8080
          },
          websocket: {
            path: '/ws',
            pingInterval: 30000,
            pongTimeout: 5000,
            maxPayload: 1024 * 1024 // 1MB
          },
          timeout: 30000,
          retryAttempts: 3,
          retryInterval: 5000
        };

      default:
        throw new Error(`不支持的传输层类型: ${type}`);
    }
  }
}

export default {
  TransportFactoryManager,
  TransportUtils,
  transportFactoryRegistry
};