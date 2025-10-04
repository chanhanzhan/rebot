/**
 * Socket适配器工厂
 * 负责创建和配置Socket适配器实例
 */

import { Logger, EventBus, DataScopeManager } from '../../../core/type';
import { AdapterFactory, AdapterConfig } from '../../abstract/adapter';
import { SocketAdapter, SocketAdapterConfig } from './adapter';
import { TransportType } from '../../abstract/transport';
import { ProtocolType } from '../../abstract/protocol';

/**
 * Socket适配器工厂实现
 */
export class SocketAdapterFactory implements AdapterFactory {
  /**
   * 创建Socket适配器实例
   */
  static async create(
    id: string,
    config: SocketAdapterConfig,
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ): Promise<SocketAdapter> {
    // 验证配置
    if (!this.validateConfig(config)) {
      throw new Error('Socket适配器配置验证失败');
    }

    // 创建适配器实例
    const adapter = new SocketAdapter(
      id,
      'socket',
      config,
      logger,
      eventBus,
      dataScopeManager
    );

    logger.info('Socket适配器创建成功', {
      id,
      transportType: config.transport.type,
      protocolType: config.protocol.type,
      mode: config.transport.config.mode
    });

    return adapter;
  }

  /**
   * 获取支持的适配器类型
   */
  static getSupportedTypes(): string[] {
    return ['socket'];
  }

  /**
   * 验证适配器配置
   */
  static validateConfig(config: SocketAdapterConfig): boolean {
    try {
      // 验证基础配置
      if (!config || typeof config !== 'object') {
        return false;
      }

      // 验证传输层配置
      if (!config.transport || config.transport.type !== TransportType.SOCKET) {
        return false;
      }

      const transportConfig = config.transport.config;
      if (!transportConfig || !transportConfig.mode) {
        return false;
      }

      // 验证不同模式的配置
      switch (transportConfig.mode) {
        case 'tcp':
          if (!transportConfig.tcp || !transportConfig.tcp.host || !transportConfig.tcp.port) {
            return false;
          }
          break;

        case 'unix':
          if (!transportConfig.unix || !transportConfig.unix.path) {
            return false;
          }
          break;

        case 'fd':
          if (!transportConfig.fd || typeof transportConfig.fd.descriptor !== 'number') {
            return false;
          }
          break;

        default:
          return false;
      }

      // 验证协议层配置
      if (!config.protocol || ![ProtocolType.JSON, ProtocolType.RAW].includes(config.protocol.type)) {
        return false;
      }

      return true;

    } catch (error) {
      return false;
    }
  }

  /**
   * 生成默认配置
   */
  static generateDefaultConfig(mode: 'tcp' | 'unix' | 'fd' = 'tcp'): SocketAdapterConfig {
    const baseConfig: SocketAdapterConfig = {
      transport: {
        type: TransportType.SOCKET,
        config: {
          type: TransportType.SOCKET,
          mode,
          keepAlive: true,
          keepAliveInitialDelay: 0,
          noDelay: true,
          encoding: 'utf8',
          bufferSize: 64 * 1024, // 64KB
          timeout: 30000,
          retryAttempts: 3,
          retryInterval: 5000
        }
      },
      protocol: {
        type: ProtocolType.JSON,
        config: {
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
          }
        }
      }
    };

    // 根据模式设置具体配置
    switch (mode) {
      case 'tcp':
        baseConfig.transport.config.tcp = {
          host: 'localhost',
          port: 8080,
          family: 4
        };
        break;

      case 'unix':
        baseConfig.transport.config.unix = {
          path: '/tmp/socket-adapter.sock',
          createDir: true
        };
        break;

      case 'fd':
        baseConfig.transport.config.fd = {
          descriptor: 0, // stdin
          readable: true,
          writable: true
        };
        break;
    }

    return baseConfig;
  }

  /**
   * 从URL创建配置
   */
  static createConfigFromUrl(url: string): SocketAdapterConfig {
    try {
      if (url.startsWith('tcp://')) {
        const parsedUrl = new URL(url);
        const config = this.generateDefaultConfig('tcp');
        config.transport.config.tcp = {
          host: parsedUrl.hostname || 'localhost',
          port: parseInt(parsedUrl.port) || 8080,
          family: 4
        };
        return config;
      } else if (url.startsWith('unix://')) {
        const path = url.replace('unix://', '');
        const config = this.generateDefaultConfig('unix');
        config.transport.config.unix = {
          path,
          createDir: true
        };
        return config;
      } else if (url.startsWith('fd://')) {
        const fd = parseInt(url.replace('fd://', ''));
        const config = this.generateDefaultConfig('fd');
        config.transport.config.fd = {
          descriptor: fd,
          readable: true,
          writable: true
        };
        return config;
      } else {
        throw new Error(`不支持的Socket URL格式: ${url}`);
      }
    } catch (error) {
      throw new Error(`解析Socket URL失败: ${(error as Error).message}`);
    }
  }

  /**
   * 创建TCP Socket适配器
   */
  static async createTcpAdapter(
    id: string,
    host: string,
    port: number,
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ): Promise<SocketAdapter> {
    const config = this.generateDefaultConfig('tcp');
    config.transport.config.tcp = { host, port, family: 4 };

    return await this.create(id, config, logger, eventBus, dataScopeManager);
  }

  /**
   * 创建Unix Socket适配器
   */
  static async createUnixAdapter(
    id: string,
    path: string,
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ): Promise<SocketAdapter> {
    const config = this.generateDefaultConfig('unix');
    config.transport.config.unix = { path, createDir: true };

    return await this.create(id, config, logger, eventBus, dataScopeManager);
  }

  /**
   * 创建文件描述符Socket适配器
   */
  static async createFdAdapter(
    id: string,
    descriptor: number,
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ): Promise<SocketAdapter> {
    const config = this.generateDefaultConfig('fd');
    config.transport.config.fd = {
      descriptor,
      readable: true,
      writable: true
    };

    return await this.create(id, config, logger, eventBus, dataScopeManager);
  }
}

export default SocketAdapterFactory;