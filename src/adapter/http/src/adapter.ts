/**
 * HTTP/OneBot适配器实现
 * 基于分层架构的HTTP适配器，支持OneBot v11/v12协议
 */

import { Logger, EventBus, DataScopeManager } from '../../../core/type';
import { AbstractLayeredAdapter, LayeredAdapterConfig } from '../../abstract/layered-adapter';
import { Transport, TransportType } from '../../abstract/transport';
import { Protocol, ProtocolType } from '../../abstract/protocol';
import { TransportFactoryManager } from '../../transport/factory';
import { ProtocolFactoryManager } from '../../protocol/factory';

/**
 * HTTP适配器配置
 */
export interface HttpAdapterConfig extends LayeredAdapterConfig {
  transport: {
    type: TransportType.HTTP | TransportType.WEBSOCKET;
    config: {
      type: TransportType.HTTP | TransportType.WEBSOCKET;
      mode: 'server' | 'client';
      server?: {
        host: string;
        port: number;
        https?: {
          enabled: boolean;
          cert?: string;
          key?: string;
          ca?: string;
        };
        cors?: {
          enabled: boolean;
          origin: string | string[];
          methods: string[];
          headers: string[];
          credentials?: boolean;
        };
        middleware?: {
          bodyParser?: {
            json?: { limit?: string };
            urlencoded?: { limit?: string; extended?: boolean };
          };
          compression?: boolean;
          helmet?: boolean;
        };
      };
      client?: {
        baseUrl: string;
        timeout?: number;
        headers?: Record<string, string>;
        auth?: {
          type: 'bearer' | 'basic' | 'custom';
          token?: string;
          username?: string;
          password?: string;
          customHeader?: string;
        };
        proxy?: {
          host: string;
          port: number;
          auth?: { username: string; password: string };
        };
      };
      websocket?: {
        path?: string;
        pingInterval?: number;
        pongTimeout?: number;
        maxPayload?: number;
        compression?: boolean;
      };
      polling?: {
        enabled: boolean;
        interval: number;
        endpoint: string;
        method: 'GET' | 'POST';
      };
      webhook?: {
        enabled: boolean;
        path: string;
        secret?: string;
        verifySignature?: boolean;
      };
      timeout?: number;
      retryAttempts?: number;
      retryInterval?: number;
    };
  };
  protocol: {
    type: ProtocolType.ONEBOT_V11 | ProtocolType.ONEBOT_V12 | ProtocolType.JSON;
    config: any;
  };
}

/**
 * HTTP/OneBot适配器实现
 */
export class HttpAdapter extends AbstractLayeredAdapter {
  private transportFactory: TransportFactoryManager;
  private protocolFactory: ProtocolFactoryManager;

  constructor(
    id: string,
    type: string,
    config: HttpAdapterConfig,
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ) {
    super(id, type, config, logger, eventBus, dataScopeManager);
    this.transportFactory = new TransportFactoryManager(logger);
    this.protocolFactory = new ProtocolFactoryManager(logger);
  }

  get httpConfig(): HttpAdapterConfig {
    return this.config as HttpAdapterConfig;
  }

  /**
   * 创建传输层实例
   */
  protected async createTransport(): Promise<Transport> {
    const config = this.httpConfig.transport.config;

    this.logger.info('创建HTTP传输层', {
      type: config.type,
      mode: config.mode,
      server: config.server,
      client: config.client,
      websocket: config.websocket
    });

    return await this.transportFactory.createTransport(config);
  }

  /**
   * 创建协议层实例
   */
  protected async createProtocol(): Promise<Protocol> {
    const config = this.httpConfig.protocol.config;

    this.logger.info('创建协议层', {
      type: this.httpConfig.protocol.type,
      config
    });

    return await this.protocolFactory.createProtocol({
      type: this.httpConfig.protocol.type,
      ...config
    });
  }

  /**
   * 适配器特定初始化逻辑
   */
  protected async onInitialize(): Promise<void> {
    this.logger.info('HTTP适配器初始化', {
      transportType: this.httpConfig.transport.type,
      protocolType: this.httpConfig.protocol.type,
      mode: this.httpConfig.transport.config.mode
    });

    // 验证配置兼容性
    this.validateConfiguration();

    // 设置适配器特定的事件监听
    this.setupAdapterEventHandlers();

    // 设置OneBot特定的事件处理
    if (this.isOneBotProtocol()) {
      this.setupOneBotEventHandlers();
    }
  }

  /**
   * 适配器特定启动逻辑
   */
  protected async onStart(): Promise<void> {
    this.logger.info('HTTP适配器启动', {
      transportStatus: this.transport?.status,
      isConnected: this.isConnected()
    });

    // 启动OneBot特定功能
    if (this.isOneBotProtocol()) {
      await this.startOneBotFeatures();
    }
  }

  /**
   * 适配器特定停止逻辑
   */
  protected async onStop(): Promise<void> {
    this.logger.info('HTTP适配器停止');

    // 停止OneBot特定功能
    if (this.isOneBotProtocol()) {
      await this.stopOneBotFeatures();
    }
  }

  /**
   * 适配器特定销毁逻辑
   */
  protected async onDestroy(): Promise<void> {
    this.logger.info('HTTP适配器销毁');

    // 清理HTTP适配器特定的资源
  }

  // ==================== 私有方法 ====================

  /**
   * 验证配置
   */
  private validateConfiguration(): void {
    const config = this.httpConfig;

    // 验证传输层配置
    if (!this.transportFactory.validateConfig(config.transport.config)) {
      throw new Error('HTTP传输层配置无效');
    }

    // 验证协议层配置
    if (!this.protocolFactory.validateConfig({
      type: config.protocol.type,
      ...config.protocol.config
    })) {
      throw new Error('协议层配置无效');
    }

    // 验证协议和传输层兼容性
    const { ProtocolUtils } = require('../../protocol/factory');
    const transportType = config.transport.type === TransportType.WEBSOCKET ? 'websocket' : 'http';
    if (!ProtocolUtils.checkCompatibility(config.protocol.type, transportType)) {
      throw new Error(`协议 ${config.protocol.type} 与 ${transportType} 传输层不兼容`);
    }

    this.logger.info('HTTP适配器配置验证通过');
  }

  /**
   * 设置适配器事件处理器
   */
  private setupAdapterEventHandlers(): void {
    // 监听传输层特定事件
    this.on('connected', () => {
      this.logger.info('HTTP连接已建立');
      this.handleHttpConnected();
    });

    this.on('disconnected', () => {
      this.logger.info('HTTP连接已断开');
      this.handleHttpDisconnected();
    });

    this.on('error', (error: Error) => {
      this.logger.error('HTTP适配器错误', error);
      this.handleHttpError(error);
    });

    // 监听消息事件
    this.on('message:received', (message) => {
      this.logger.debug('HTTP适配器接收到消息', {
        messageId: message.id,
        type: message.type,
        userId: message.userId
      });
    });

    this.on('message:sent', (message) => {
      this.logger.debug('HTTP适配器发送消息', {
        messageId: message.id,
        type: message.type
      });
    });
  }

  /**
   * 设置OneBot特定事件处理器
   */
  private setupOneBotEventHandlers(): void {
    // 监听OneBot特定事件
    this.on('onebot:heartbeat', (data) => {
      this.logger.debug('收到OneBot心跳', data);
      this.handleOneBotHeartbeat(data);
    });

    this.on('onebot:action', (action) => {
      this.logger.debug('收到OneBot动作请求', action);
      this.handleOneBotAction(action);
    });

    this.on('onebot:event', (event) => {
      this.logger.debug('收到OneBot事件', event);
      this.handleOneBotEvent(event);
    });
  }

  /**
   * 处理HTTP连接建立
   */
  private handleHttpConnected(): void {
    // 可以在这里添加连接建立后的逻辑
    // 例如：发送认证信息、注册webhook等
    this.logger.info('HTTP连接处理完成');
  }

  /**
   * 处理HTTP连接断开
   */
  private handleHttpDisconnected(): void {
    // 可以在这里添加连接断开后的逻辑
    // 例如：清理会话、触发重连等
    this.logger.info('HTTP断开连接处理完成');
  }

  /**
   * 处理HTTP错误
   */
  private handleHttpError(error: Error): void {
    // 可以在这里添加错误处理逻辑
    // 例如：错误恢复、告警通知等
    this.logger.error('HTTP错误处理', error);

    // 根据错误类型决定是否需要重连
    if (this.shouldReconnectOnError(error)) {
      this.logger.info('准备重新连接HTTP');
      // 这里可以触发重连逻辑
    }
  }

  /**
   * 判断是否应该在错误时重连
   */
  private shouldReconnectOnError(error: Error): boolean {
    // 根据错误类型判断是否需要重连
    const reconnectableErrors = [
      'ECONNRESET',
      'ECONNREFUSED',
      'ETIMEDOUT',
      'ENOTFOUND',
      'ECONNABORTED'
    ];

    return reconnectableErrors.some(errorCode =>
      error.message.includes(errorCode)
    );
  }

  /**
   * 检查是否是OneBot协议
   */
  private isOneBotProtocol(): boolean {
    const protocolType = this.httpConfig.protocol.type;
    return protocolType === ProtocolType.ONEBOT_V11 || protocolType === ProtocolType.ONEBOT_V12;
  }

  /**
   * 启动OneBot特定功能
   */
  private async startOneBotFeatures(): Promise<void> {
    const config = this.httpConfig.protocol.config;

    // 启动心跳
    if (config.features?.enableHeartbeat) {
      this.startHeartbeat(config.features.heartbeatInterval || 30000);
    }

    // 注册OneBot API端点
    if (this.httpConfig.transport.config.mode === 'server') {
      this.registerOneBotApiEndpoints();
    }

    this.logger.info('OneBot特定功能启动完成');
  }

  /**
   * 停止OneBot特定功能
   */
  private async stopOneBotFeatures(): Promise<void> {
    // 停止心跳
    this.stopHeartbeat();

    this.logger.info('OneBot特定功能停止完成');
  }

  /**
   * 启动心跳
   */
  private heartbeatTimer?: NodeJS.Timeout;

  private startHeartbeat(interval: number): void {
    this.heartbeatTimer = setInterval(() => {
      this.sendHeartbeat();
    }, interval);
  }

  /**
   * 停止心跳
   */
  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = undefined;
    }
  }

  /**
   * 发送心跳
   */
  private async sendHeartbeat(): Promise<void> {
    try {
      const heartbeatData = {
        time: Math.floor(Date.now() / 1000),
        self_id: this.httpConfig.protocol.config.botInfo?.selfId || 'unknown',
        post_type: 'meta_event',
        meta_event_type: 'heartbeat',
        status: {
          online: this.isConnected(),
          good: true
        },
        interval: this.httpConfig.protocol.config.features?.heartbeatInterval || 30000
      };

      this.emit('onebot:heartbeat', heartbeatData);
      this.logger.debug('发送OneBot心跳', heartbeatData);

    } catch (error) {
      this.logger.error('发送心跳失败', error as Error);
    }
  }

  /**
   * 注册OneBot API端点
   */
  private registerOneBotApiEndpoints(): void {
    // 这里可以注册OneBot标准的API端点
    // 例如：/send_private_msg, /send_group_msg, /get_login_info等
    this.logger.info('注册OneBot API端点');
  }

  /**
   * 处理OneBot心跳
   */
  private handleOneBotHeartbeat(data: any): void {
    // 处理接收到的心跳数据
    this.logger.debug('处理OneBot心跳', data);
  }

  /**
   * 处理OneBot动作请求
   */
  private handleOneBotAction(action: any): void {
    // 处理OneBot动作请求
    this.logger.debug('处理OneBot动作', action);
  }

  /**
   * 处理OneBot事件
   */
  private handleOneBotEvent(event: any): void {
    // 处理OneBot事件
    this.logger.debug('处理OneBot事件', event);
  }

  /**
   * 获取HTTP适配器特定信息
   */
  getHttpInfo() {
    const config = this.httpConfig;
    return {
      transportType: config.transport.type,
      protocolType: config.protocol.type,
      mode: config.transport.config.mode,
      isConnected: this.isConnected(),
      stats: this.getStats(),
      config: {
        server: config.transport.config.server,
        client: config.transport.config.client,
        websocket: config.transport.config.websocket,
        webhook: config.transport.config.webhook
      },
      onebot: this.isOneBotProtocol() ? {
        version: config.protocol.config.version,
        botInfo: config.protocol.config.botInfo,
        features: config.protocol.config.features
      } : undefined
    };
  }
}

export default HttpAdapter;