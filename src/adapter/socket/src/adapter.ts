/**
 * Socket适配器实现
 * 基于分层架构的Socket描述符适配器
 */

import { Logger, EventBus, DataScopeManager } from '../../../core/type';
import { AbstractLayeredAdapter, LayeredAdapterConfig } from '../../abstract/layered-adapter';
import { Transport, TransportType } from '../../abstract/transport';
import { Protocol, ProtocolType } from '../../abstract/protocol';
import { TransportFactoryManager } from '../../transport/factory';
import { ProtocolFactoryManager } from '../../protocol/factory';

/**
 * Socket适配器配置
 */
export interface SocketAdapterConfig extends LayeredAdapterConfig {
  transport: {
    type: TransportType.SOCKET;
    config: {
      type: TransportType.SOCKET;
      mode: 'tcp' | 'unix' | 'fd';
      tcp?: {
        host: string;
        port: number;
        family?: 4 | 6;
      };
      unix?: {
        path: string;
        createDir?: boolean;
      };
      fd?: {
        descriptor: number;
        readable?: boolean;
        writable?: boolean;
      };
      keepAlive?: boolean;
      keepAliveInitialDelay?: number;
      noDelay?: boolean;
      encoding?: BufferEncoding;
      bufferSize?: number;
      timeout?: number;
      retryAttempts?: number;
      retryInterval?: number;
    };
  };
  protocol: {
    type: ProtocolType.JSON | ProtocolType.RAW;
    config: any;
  };
}

/**
 * Socket适配器实现
 */
export class SocketAdapter extends AbstractLayeredAdapter {
  private transportFactory: TransportFactoryManager;
  private protocolFactory: ProtocolFactoryManager;

  constructor(
    id: string,
    type: string,
    config: SocketAdapterConfig,
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ) {
    super(id, type, config, logger, eventBus, dataScopeManager);
    this.transportFactory = new TransportFactoryManager(logger);
    this.protocolFactory = new ProtocolFactoryManager(logger);
  }

  get socketConfig(): SocketAdapterConfig {
    return this.config as SocketAdapterConfig;
  }

  /**
   * 创建传输层实例
   */
  protected async createTransport(): Promise<Transport> {
    const config = this.socketConfig.transport.config;

    this.logger.info('创建Socket传输层', {
      mode: config.mode,
      tcp: config.tcp,
      unix: config.unix,
      fd: config.fd
    });

    return await this.transportFactory.createTransport(config);
  }

  /**
   * 创建协议层实例
   */
  protected async createProtocol(): Promise<Protocol> {
    const config = this.socketConfig.protocol.config;

    this.logger.info('创建协议层', {
      type: this.socketConfig.protocol.type,
      config
    });

    return await this.protocolFactory.createProtocol({
      type: this.socketConfig.protocol.type,
      ...config
    });
  }

  /**
   * 适配器特定初始化逻辑
   */
  protected async onInitialize(): Promise<void> {
    this.logger.info('Socket适配器初始化', {
      transportType: this.socketConfig.transport.type,
      protocolType: this.socketConfig.protocol.type,
      mode: this.socketConfig.transport.config.mode
    });

    // 验证配置兼容性
    this.validateConfiguration();

    // 设置适配器特定的事件监听
    this.setupAdapterEventHandlers();
  }

  /**
   * 适配器特定启动逻辑
   */
  protected async onStart(): Promise<void> {
    this.logger.info('Socket适配器启动', {
      transportStatus: this.transport?.status,
      isConnected: this.isConnected()
    });

    // 可以在这里添加Socket适配器特定的启动逻辑
    // 例如：注册特定的消息处理器、启动监控等
  }

  /**
   * 适配器特定停止逻辑
   */
  protected async onStop(): Promise<void> {
    this.logger.info('Socket适配器停止');

    // 可以在这里添加Socket适配器特定的停止逻辑
    // 例如：清理资源、保存状态等
  }

  /**
   * 适配器特定销毁逻辑
   */
  protected async onDestroy(): Promise<void> {
    this.logger.info('Socket适配器销毁');

    // 清理Socket适配器特定的资源
  }

  // ==================== 私有方法 ====================

  /**
   * 验证配置
   */
  private validateConfiguration(): void {
    const config = this.socketConfig;

    // 验证传输层配置
    if (!this.transportFactory.validateConfig(config.transport.config)) {
      throw new Error('Socket传输层配置无效');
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
    if (!ProtocolUtils.checkCompatibility(config.protocol.type, 'socket')) {
      throw new Error(`协议 ${config.protocol.type} 与 Socket 传输层不兼容`);
    }

    this.logger.info('Socket适配器配置验证通过');
  }

  /**
   * 设置适配器事件处理器
   */
  private setupAdapterEventHandlers(): void {
    // 监听传输层特定事件
    this.on('connected', () => {
      this.logger.info('Socket连接已建立');
      this.handleSocketConnected();
    });

    this.on('disconnected', () => {
      this.logger.info('Socket连接已断开');
      this.handleSocketDisconnected();
    });

    this.on('error', (error: Error) => {
      this.logger.error('Socket适配器错误', error);
      this.handleSocketError(error);
    });

    // 监听消息事件
    this.on('message:received', (message) => {
      this.logger.debug('Socket适配器接收到消息', {
        messageId: message.id,
        type: message.type,
        userId: message.userId
      });
    });

    this.on('message:sent', (message) => {
      this.logger.debug('Socket适配器发送消息', {
        messageId: message.id,
        type: message.type
      });
    });
  }

  /**
   * 处理Socket连接建立
   */
  private handleSocketConnected(): void {
    // 可以在这里添加连接建立后的逻辑
    // 例如：发送认证信息、初始化会话等
    this.logger.info('Socket连接处理完成');
  }

  /**
   * 处理Socket连接断开
   */
  private handleSocketDisconnected(): void {
    // 可以在这里添加连接断开后的逻辑
    // 例如：清理会话、触发重连等
    this.logger.info('Socket断开连接处理完成');
  }

  /**
   * 处理Socket错误
   */
  private handleSocketError(error: Error): void {
    // 可以在这里添加错误处理逻辑
    // 例如：错误恢复、告警通知等
    this.logger.error('Socket错误处理', error);

    // 根据错误类型决定是否需要重连
    if (this.shouldReconnectOnError(error)) {
      this.logger.info('准备重新连接Socket');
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
      'ENOTFOUND'
    ];

    return reconnectableErrors.some(errorCode =>
      error.message.includes(errorCode)
    );
  }

  /**
   * 获取Socket适配器特定信息
   */
  getSocketInfo() {
    const config = this.socketConfig;
    return {
      mode: config.transport.config.mode,
      transportType: config.transport.type,
      protocolType: config.protocol.type,
      isConnected: this.isConnected(),
      stats: this.getStats(),
      config: {
        tcp: config.transport.config.tcp,
        unix: config.transport.config.unix,
        fd: config.transport.config.fd
      }
    };
  }
}

export default SocketAdapter;