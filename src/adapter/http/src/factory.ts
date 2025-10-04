/**
 * HTTP/OneBot适配器工厂
 * 负责创建和配置HTTP适配器实例
 */

import { Logger, EventBus, DataScopeManager } from '../../../core/type';
import { AdapterFactory, AdapterConfig } from '../../abstract/adapter';
import { HttpAdapter, HttpAdapterConfig } from './adapter';
import { TransportType } from '../../abstract/transport';
import { ProtocolType } from '../../abstract/protocol';

/**
 * HTTP适配器工厂实现
 */
export class HttpAdapterFactory implements AdapterFactory {
  /**
   * 创建HTTP适配器实例
   */
  static async create(
    id: string,
    config: HttpAdapterConfig,
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ): Promise<HttpAdapter> {
    // 验证配置
    if (!this.validateConfig(config)) {
      throw new Error('HTTP适配器配置验证失败');
    }

    // 创建适配器实例
    const adapter = new HttpAdapter(
      id,
      'http',
      config,
      logger,
      eventBus,
      dataScopeManager
    );

    logger.info('HTTP适配器创建成功', {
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
    return ['http', 'onebot', 'websocket'];
  }

  /**
   * 验证适配器配置
   */
  static validateConfig(config: HttpAdapterConfig): boolean {
    try {
      // 验证基础配置
      if (!config || typeof config !== 'object') {
        return false;
      }

      // 验证传输层配置
      if (!config.transport || ![TransportType.HTTP, TransportType.WEBSOCKET].includes(config.transport.type)) {
        return false;
      }

      const transportConfig = config.transport.config;
      if (!transportConfig || !transportConfig.mode) {
        return false;
      }

      // 验证不同模式的配置
      switch (transportConfig.mode) {
        case 'server':
          if (!transportConfig.server || !transportConfig.server.host || !transportConfig.server.port) {
            return false;
          }
          break;

        case 'client':
          if (!transportConfig.client || !transportConfig.client.baseUrl) {
            return false;
          }
          break;

        default:
          return false;
      }

      // 验证协议层配置
      if (!config.protocol || ![
        ProtocolType.ONEBOT_V11,
        ProtocolType.ONEBOT_V12,
        ProtocolType.JSON
      ].includes(config.protocol.type)) {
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
  static generateDefaultConfig(
    protocol: 'onebot_v11' | 'onebot_v12' | 'json' = 'onebot_v11',
    mode: 'server' | 'client' = 'server',
    transport: 'http' | 'websocket' = 'http'
  ): HttpAdapterConfig {
    const protocolType = protocol === 'onebot_v11' ? ProtocolType.ONEBOT_V11 :
                        protocol === 'onebot_v12' ? ProtocolType.ONEBOT_V12 :
                        ProtocolType.JSON;

    const transportType = transport === 'websocket' ? TransportType.WEBSOCKET : TransportType.HTTP;

    const baseConfig: HttpAdapterConfig = {
      transport: {
        type: transportType,
        config: {
          type: transportType,
          mode,
          timeout: 30000,
          retryAttempts: 3,
          retryInterval: 5000
        }
      },
      protocol: {
        type: protocolType,
        config: this.generateProtocolConfig(protocolType)
      }
    };

    // 根据模式设置具体配置
    if (mode === 'server') {
      baseConfig.transport.config.server = {
        host: '0.0.0.0',
        port: 8080,
        cors: {
          enabled: true,
          origin: '*',
          methods: ['GET', 'POST', 'PUT', 'DELETE'],
          headers: ['Content-Type', 'Authorization']
        },
        middleware: {
          bodyParser: {
            json: { limit: '10mb' },
            urlencoded: { limit: '10mb', extended: true }
          },
          compression: true,
          helmet: true
        }
      };

      if (transportType === TransportType.WEBSOCKET) {
        baseConfig.transport.config.websocket = {
          path: '/ws',
          pingInterval: 30000,
          pongTimeout: 5000,
          maxPayload: 1024 * 1024, // 1MB
          compression: true
        };
      }

      // 服务器模式的webhook配置
      if (protocolType === ProtocolType.ONEBOT_V11 || protocolType === ProtocolType.ONEBOT_V12) {
        baseConfig.transport.config.webhook = {
          enabled: true,
          path: '/webhook',
          verifySignature: false
        };
      }
    } else {
      baseConfig.transport.config.client = {
        baseUrl: 'http://localhost:5700',
        timeout: 30000,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'ReBot-HTTP-Adapter/1.0'
        }
      };

      // 客户端模式的轮询配置
      baseConfig.transport.config.polling = {
        enabled: false,
        interval: 1000,
        endpoint: '/get_updates',
        method: 'GET'
      };
    }

    return baseConfig;
  }

  /**
   * 生成协议配置
   */
  private static generateProtocolConfig(protocolType: ProtocolType): any {
    switch (protocolType) {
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
          }
        };

      default:
        throw new Error(`不支持的协议类型: ${protocolType}`);
    }
  }

  /**
   * 从URL创建配置
   */
  static createConfigFromUrl(url: string, protocol: 'onebot_v11' | 'onebot_v12' | 'json' = 'onebot_v11'): HttpAdapterConfig {
    try {
      const parsedUrl = new URL(url);
      let transport: 'http' | 'websocket';

      if (parsedUrl.protocol === 'ws:' || parsedUrl.protocol === 'wss:') {
        transport = 'websocket';
      } else if (parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:') {
        transport = 'http';
      } else {
        throw new Error(`不支持的协议: ${parsedUrl.protocol}`);
      }

      const config = this.generateDefaultConfig(protocol, 'client', transport);
      config.transport.config.client = {
        baseUrl: url,
        timeout: 30000,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'ReBot-HTTP-Adapter/1.0'
        }
      };

      return config;
    } catch (error) {
      throw new Error(`解析HTTP URL失败: ${(error as Error).message}`);
    }
  }

  /**
   * 创建OneBot v11服务器适配器
   */
  static async createOneBotV11Server(
    id: string,
    port: number,
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ): Promise<HttpAdapter> {
    const config = this.generateDefaultConfig('onebot_v11', 'server', 'http');
    config.transport.config.server!.port = port;

    return await this.create(id, config, logger, eventBus, dataScopeManager);
  }

  /**
   * 创建OneBot v12服务器适配器
   */
  static async createOneBotV12Server(
    id: string,
    port: number,
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ): Promise<HttpAdapter> {
    const config = this.generateDefaultConfig('onebot_v12', 'server', 'http');
    config.transport.config.server!.port = port;

    return await this.create(id, config, logger, eventBus, dataScopeManager);
  }

  /**
   * 创建WebSocket OneBot服务器适配器
   */
  static async createOneBotWebSocketServer(
    id: string,
    port: number,
    version: 'v11' | 'v12' = 'v11',
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ): Promise<HttpAdapter> {
    const protocol = version === 'v11' ? 'onebot_v11' : 'onebot_v12';
    const config = this.generateDefaultConfig(protocol, 'server', 'websocket');
    config.transport.config.server!.port = port;

    return await this.create(id, config, logger, eventBus, dataScopeManager);
  }

  /**
   * 创建OneBot客户端适配器
   */
  static async createOneBotClient(
    id: string,
    baseUrl: string,
    version: 'v11' | 'v12' = 'v11',
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ): Promise<HttpAdapter> {
    const protocol = version === 'v11' ? 'onebot_v11' : 'onebot_v12';
    const config = this.createConfigFromUrl(baseUrl, protocol);

    return await this.create(id, config, logger, eventBus, dataScopeManager);
  }

  /**
   * 创建JSON HTTP适配器
   */
  static async createJsonHttpAdapter(
    id: string,
    mode: 'server' | 'client',
    config: { port?: number; baseUrl?: string },
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ): Promise<HttpAdapter> {
    const adapterConfig = this.generateDefaultConfig('json', mode, 'http');

    if (mode === 'server' && config.port) {
      adapterConfig.transport.config.server!.port = config.port;
    } else if (mode === 'client' && config.baseUrl) {
      adapterConfig.transport.config.client!.baseUrl = config.baseUrl;
    }

    return await this.create(id, adapterConfig, logger, eventBus, dataScopeManager);
  }
}

export default HttpAdapterFactory;