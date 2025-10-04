/**
 * 传输层抽象接口
 * 定义不同类型的传输机制（Socket、HTTP、Platform）
 */

import { EventEmitter } from 'events';
import { Logger } from '../../core/type';

/**
 * 传输层类型
 */
export enum TransportType {
  SOCKET = 'socket',      // Socket文件描述符传输
  HTTP = 'http',          // HTTP协议传输
  WEBSOCKET = 'websocket', // WebSocket协议传输
  PLATFORM = 'platform'   // 特定平台API传输
}

/**
 * 传输层状态
 */
export enum TransportStatus {
  IDLE = 'idle',
  CONNECTING = 'connecting',
  CONNECTED = 'connected',
  DISCONNECTING = 'disconnecting',
  DISCONNECTED = 'disconnected',
  ERROR = 'error'
}

/**
 * 传输层配置
 */
export interface TransportConfig {
  type: TransportType;
  timeout?: number;
  retryAttempts?: number;
  retryInterval?: number;
  [key: string]: any; // 允许特定传输层的自定义配置
}

/**
 * 传输层消息
 */
export interface TransportMessage {
  id: string;
  timestamp: number;
  data: Buffer | string | object;
  headers?: Record<string, string>;
  metadata?: Record<string, any>;
}

/**
 * 传输层接口
 */
export interface Transport extends EventEmitter {
  readonly type: TransportType;
  readonly status: TransportStatus;
  readonly config: TransportConfig;

  /**
   * 连接传输层
   */
  connect(): Promise<void>;

  /**
   * 断开传输层连接
   */
  disconnect(): Promise<void>;

  /**
   * 发送数据
   */
  send(message: TransportMessage): Promise<void>;

  /**
   * 检查连接状态
   */
  isConnected(): boolean;

  /**
   * 获取传输层统计信息
   */
  getStats(): TransportStats;

  /**
   * 重置统计信息
   */
  resetStats(): void;
}

/**
 * 传输层统计信息
 */
export interface TransportStats {
  messagesSent: number;
  messagesReceived: number;
  bytesTransferred: number;
  errors: number;
  uptime: number;
  connectionCount: number;
  lastActivity: number;
}

/**
 * 抽象传输层基类
 */
export abstract class AbstractTransport extends EventEmitter implements Transport {
  protected _status: TransportStatus = TransportStatus.IDLE;
  protected logger: Logger;
  protected stats: TransportStats;
  protected startTime: number = 0;

  constructor(
    public readonly type: TransportType,
    public readonly config: TransportConfig,
    logger: Logger
  ) {
    super();
    this.logger = logger.child(`transport:${type}`);
    this.stats = {
      messagesSent: 0,
      messagesReceived: 0,
      bytesTransferred: 0,
      errors: 0,
      uptime: 0,
      connectionCount: 0,
      lastActivity: Date.now()
    };
    this.setupEventHandlers();
  }

  get status(): TransportStatus {
    return this._status;
  }

  /**
   * 连接传输层
   */
  async connect(): Promise<void> {
    if (this._status === TransportStatus.CONNECTED) {
      return;
    }

    try {
      this._status = TransportStatus.CONNECTING;
      this.logger.info('连接传输层');

      await this.onConnect();

      this._status = TransportStatus.CONNECTED;
      this.stats.connectionCount++;
      this.startTime = Date.now();
      this.stats.lastActivity = Date.now();

      this.logger.info('传输层连接成功');
      this.emit('connected');

    } catch (error) {
      this._status = TransportStatus.ERROR;
      this.stats.errors++;
      this.logger.error('传输层连接失败', error as Error);
      this.emit('error', error);
      throw error;
    }
  }

  /**
   * 断开传输层连接
   */
  async disconnect(): Promise<void> {
    if (this._status === TransportStatus.DISCONNECTED) {
      return;
    }

    try {
      this._status = TransportStatus.DISCONNECTING;
      this.logger.info('断开传输层连接');

      await this.onDisconnect();

      this._status = TransportStatus.DISCONNECTED;
      this.logger.info('传输层连接已断开');
      this.emit('disconnected');

    } catch (error) {
      this.stats.errors++;
      this.logger.error('断开传输层连接失败', error as Error);
      this.emit('error', error);
      throw error;
    }
  }

  /**
   * 发送数据
   */
  async send(message: TransportMessage): Promise<void> {
    if (!this.isConnected()) {
      throw new Error('传输层未连接');
    }

    try {
      await this.onSend(message);

      this.stats.messagesSent++;
      this.stats.bytesTransferred += this.calculateMessageSize(message);
      this.stats.lastActivity = Date.now();

      this.emit('message:sent', message);

    } catch (error) {
      this.stats.errors++;
      this.logger.error('发送消息失败', error as Error, { messageId: message.id });
      this.emit('error', error);
      throw error;
    }
  }

  /**
   * 检查连接状态
   */
  isConnected(): boolean {
    return this._status === TransportStatus.CONNECTED;
  }

  /**
   * 获取传输层统计信息
   */
  getStats(): TransportStats {
    return {
      ...this.stats,
      uptime: this.startTime > 0 ? Date.now() - this.startTime : 0
    };
  }

  /**
   * 重置统计信息
   */
  resetStats(): void {
    this.stats = {
      messagesSent: 0,
      messagesReceived: 0,
      bytesTransferred: 0,
      errors: 0,
      uptime: 0,
      connectionCount: 0,
      lastActivity: Date.now()
    };
  }

  /**
   * 处理接收到的消息
   */
  protected handleReceivedMessage(message: TransportMessage): void {
    this.stats.messagesReceived++;
    this.stats.bytesTransferred += this.calculateMessageSize(message);
    this.stats.lastActivity = Date.now();

    this.emit('message:received', message);
  }

  /**
   * 计算消息大小
   */
  private calculateMessageSize(message: TransportMessage): number {
    if (Buffer.isBuffer(message.data)) {
      return message.data.length;
    } else if (typeof message.data === 'string') {
      return Buffer.byteLength(message.data, 'utf8');
    } else if (typeof message.data === 'object') {
      return Buffer.byteLength(JSON.stringify(message.data), 'utf8');
    }
    return 0;
  }

  /**
   * 设置事件处理器
   */
  private setupEventHandlers(): void {
    this.on('error', (error: Error) => {
      this.stats.errors++;
      this.logger.error('传输层错误', error);
    });
  }

  // ==================== 抽象方法 ====================

  /**
   * 子类实现：连接逻辑
   */
  protected abstract onConnect(): Promise<void>;

  /**
   * 子类实现：断开连接逻辑
   */
  protected abstract onDisconnect(): Promise<void>;

  /**
   * 子类实现：发送消息逻辑
   */
  protected abstract onSend(message: TransportMessage): Promise<void>;
}

/**
 * 传输层工厂接口
 */
export interface TransportFactory {
  /**
   * 创建传输层实例
   */
  create(config: TransportConfig, logger: Logger): Promise<Transport>;

  /**
   * 获取支持的传输层类型
   */
  getSupportedTypes(): TransportType[];

  /**
   * 验证配置
   */
  validateConfig(config: TransportConfig): boolean;
}

export default {
  TransportType,
  TransportStatus,
  AbstractTransport
};