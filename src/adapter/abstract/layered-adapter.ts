/**
 * 分层适配器架构
 * 结合传输层和协议层的完整适配器实现
 */

import { EventEmitter } from 'events';
import {
  BaseAdapter,
  AdapterConfig,
  AdapterId,
  Message,
  LifecycleStatus,
  Logger,
  EventBus,
  AdapterError,
  DataScopeManager,
  DataAccessAPI
} from '../../core/type';
import { Transport, TransportType, TransportConfig, TransportMessage } from './transport';
import { Protocol, ProtocolType, ProtocolConfig } from './protocol';

/**
 * 分层适配器配置
 */
export interface LayeredAdapterConfig extends AdapterConfig {
  transport: {
    type: TransportType;
    config: TransportConfig;
  };
  protocol: {
    type: ProtocolType;
    config: ProtocolConfig;
  };
}

/**
 * 分层适配器统计信息
 */
export interface LayeredAdapterStats {
  // 适配器级别统计
  messagesSent: number;
  messagesReceived: number;
  errors: number;
  uptime: number;
  lastActivity: number;

  // 传输层统计
  transport: {
    type: TransportType;
    status: string;
    stats: any;
  };

  // 协议层统计
  protocol: {
    type: ProtocolType;
    stats: any;
  };
}

/**
 * 分层适配器抽象基类
 */
export abstract class AbstractLayeredAdapter extends EventEmitter implements BaseAdapter {
  protected _status: LifecycleStatus = LifecycleStatus.CREATED;
  protected logger: Logger;
  protected eventBus?: EventBus;
  protected dataScopeManager?: DataScopeManager;
  protected dataAccess?: DataAccessAPI;
  protected transport?: Transport;
  protected protocol?: Protocol;
  protected stats: LayeredAdapterStats;
  protected startTime: number = 0;

  constructor(
    public readonly id: AdapterId,
    public readonly type: string,
    public readonly config: LayeredAdapterConfig,
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ) {
    super();
    this.logger = logger.child(`layered-adapter:${this.id}`);
    this.eventBus = eventBus;
    this.dataScopeManager = dataScopeManager;

    // 创建数据访问API实例
    if (dataScopeManager) {
      const { DataAccessAPI } = require('../../core/data-scope');
      this.dataAccess = new DataAccessAPI(dataScopeManager, this.id);
    }

    // 初始化统计信息
    this.stats = {
      messagesSent: 0,
      messagesReceived: 0,
      errors: 0,
      uptime: 0,
      lastActivity: Date.now(),
      transport: {
        type: config.transport.type,
        status: 'idle',
        stats: {}
      },
      protocol: {
        type: config.protocol.type,
        stats: {}
      }
    };

    this.setupEventHandlers();
  }

  // ==================== 生命周期方法 ====================

  getStatus(): LifecycleStatus {
    return this._status;
  }

  async initialize(): Promise<void> {
    if (this._status !== LifecycleStatus.CREATED) {
      throw new AdapterError(`适配器状态错误: ${this._status}`, this.id);
    }

    try {
      this._status = LifecycleStatus.INITIALIZING;
      this.logger.info('初始化分层适配器');

      // 创建传输层
      this.transport = await this.createTransport();
      this.logger.info('传输层创建完成', { type: this.config.transport.type });

      // 创建协议层
      this.protocol = await this.createProtocol();
      this.logger.info('协议层创建完成', { type: this.config.protocol.type });

      // 初始化协议层（绑定传输层）
      await this.protocol.initialize(this.transport);

      // 设置事件监听
      this.setupLayerEventHandlers();

      // 执行子类初始化逻辑
      await this.onInitialize();

      this._status = LifecycleStatus.INITIALIZED;
      this.logger.info('分层适配器初始化完成');

      await this.eventBus?.emit('adapter:initialized', {
        adapterId: this.id,
        adapter: this
      });

    } catch (error) {
      this._status = LifecycleStatus.ERROR;
      this.stats.errors++;
      this.logger.error('分层适配器初始化失败', error as Error);
      throw new AdapterError(`初始化失败: ${(error as Error).message}`, this.id);
    }
  }

  async start(): Promise<void> {
    if (this._status !== LifecycleStatus.INITIALIZED) {
      throw new AdapterError(`适配器状态错误: ${this._status}`, this.id);
    }

    try {
      this._status = LifecycleStatus.STARTING;
      this.startTime = Date.now();
      this.logger.info('启动分层适配器');

      // 连接传输层
      if (this.transport) {
        await this.transport.connect();
        this.logger.info('传输层连接成功');
      }

      // 执行子类启动逻辑
      await this.onStart();

      this._status = LifecycleStatus.RUNNING;
      this.logger.info('分层适配器启动完成');

      await this.eventBus?.emit('adapter:started', {
        adapterId: this.id,
        adapter: this
      });

    } catch (error) {
      this._status = LifecycleStatus.ERROR;
      this.stats.errors++;
      this.logger.error('分层适配器启动失败', error as Error);
      throw new AdapterError(`启动失败: ${(error as Error).message}`, this.id);
    }
  }

  async stop(): Promise<void> {
    if (this._status !== LifecycleStatus.RUNNING) {
      this.logger.warn('适配器未在运行状态', { status: this._status });
      return;
    }

    try {
      this._status = LifecycleStatus.STOPPING;
      this.logger.info('停止分层适配器');

      // 执行子类停止逻辑
      await this.onStop();

      // 断开传输层连接
      if (this.transport) {
        await this.transport.disconnect();
        this.logger.info('传输层连接已断开');
      }

      this._status = LifecycleStatus.STOPPED;
      this.logger.info('分层适配器已停止');

      await this.eventBus?.emit('adapter:stopped', {
        adapterId: this.id,
        adapter: this
      });

    } catch (error) {
      this._status = LifecycleStatus.ERROR;
      this.stats.errors++;
      this.logger.error('分层适配器停止失败', error as Error);
      throw new AdapterError(`停止失败: ${(error as Error).message}`, this.id);
    }
  }

  async destroy(): Promise<void> {
    try {
      this._status = LifecycleStatus.DESTROYING;
      this.logger.info('销毁分层适配器');

      // 停止适配器
      if (this._status === LifecycleStatus.RUNNING) {
        await this.stop();
      }

      // 销毁协议层
      if (this.protocol) {
        await this.protocol.destroy();
        this.protocol = undefined;
      }

      // 清理传输层
      if (this.transport) {
        if (this.transport.isConnected()) {
          await this.transport.disconnect();
        }
        this.transport = undefined;
      }

      // 执行子类销毁逻辑
      await this.onDestroy();

      // 移除所有事件监听器
      this.removeAllListeners();

      this._status = LifecycleStatus.DESTROYED;
      this.logger.info('分层适配器已销毁');

      await this.eventBus?.emit('adapter:destroyed', {
        adapterId: this.id,
        adapter: this
      });

    } catch (error) {
      this._status = LifecycleStatus.ERROR;
      this.stats.errors++;
      this.logger.error('分层适配器销毁失败', error as Error);
      throw new AdapterError(`销毁失败: ${(error as Error).message}`, this.id);
    }
  }

  // ==================== 消息处理 ====================

  async sendMessage(message: Message): Promise<void> {
    if (!this.isConnected()) {
      throw new AdapterError('适配器未连接', this.id);
    }

    try {
      this.logger.debug('发送消息', { messageId: message.id, type: message.type });

      // 使用协议层编码消息
      const transportMessage = await this.protocol!.encode(message);

      // 使用传输层发送消息
      await this.transport!.send(transportMessage);

      this.stats.messagesSent++;
      this.stats.lastActivity = Date.now();

      this.emit('message:sent', message);
      await this.eventBus?.emit('message:sent', {
        message,
        adapterId: this.id
      });

    } catch (error) {
      this.stats.errors++;
      this.logger.error('发送消息失败', error as Error, { messageId: message.id });

      await this.eventBus?.emit('message:error', {
        message,
        adapterId: this.id,
        error: error as Error
      });

      throw new AdapterError(`发送消息失败: ${(error as Error).message}`, this.id);
    }
  }

  /**
   * 检查是否已连接
   */
  isConnected(): boolean {
    return this.transport?.isConnected() ?? false;
  }

  /**
   * 获取统计信息
   */
  getStats(): LayeredAdapterStats {
    return {
      ...this.stats,
      uptime: this.startTime > 0 ? Date.now() - this.startTime : 0,
      transport: {
        type: this.config.transport.type,
        status: this.transport?.status ?? 'unknown',
        stats: this.transport?.getStats() ?? {}
      },
      protocol: {
        type: this.config.protocol.type,
        stats: this.protocol?.getStats() ?? {}
      }
    };
  }

  /**
   * 重置统计信息
   */
  resetStats(): void {
    this.stats = {
      messagesSent: 0,
      messagesReceived: 0,
      errors: 0,
      uptime: 0,
      lastActivity: Date.now(),
      transport: {
        type: this.config.transport.type,
        status: this.transport?.status ?? 'unknown',
        stats: {}
      },
      protocol: {
        type: this.config.protocol.type,
        stats: {}
      }
    };

    this.transport?.resetStats();
    this.protocol?.resetStats();
  }

  // ==================== 私有方法 ====================

  /**
   * 设置事件处理器
   */
  private setupEventHandlers(): void {
    this.on('error', (error: Error) => {
      this.stats.errors++;
      this.logger.error('分层适配器错误', error);
    });
  }

  /**
   * 设置层级事件处理器
   */
  private setupLayerEventHandlers(): void {
    if (this.transport) {
      this.transport.on('error', (error: Error) => {
        this.logger.error('传输层错误', error);
        this.emit('error', error);
      });

      this.transport.on('connected', () => {
        this.emit('connected');
      });

      this.transport.on('disconnected', () => {
        this.emit('disconnected');
      });
    }

    if (this.protocol) {
      this.protocol.on('error', (error: Error) => {
        this.logger.error('协议层错误', error);
        this.emit('error', error);
      });

      this.protocol.on('message:decoded', (message: Message) => {
        this.handleReceivedMessage(message);
      });
    }
  }

  /**
   * 处理接收到的消息
   */
  private async handleReceivedMessage(message: Message): Promise<void> {
    try {
      this.stats.messagesReceived++;
      this.stats.lastActivity = Date.now();

      this.logger.debug('接收到消息', { messageId: message.id, type: message.type });

      this.emit('message:received', message);
      await this.eventBus?.emit('message:received', {
        message,
        adapterId: this.id
      });

    } catch (error) {
      this.stats.errors++;
      this.logger.error('处理接收消息失败', error as Error, { messageId: message.id });
    }
  }

  // ==================== 抽象方法 ====================

  /**
   * 创建传输层实例
   */
  protected abstract createTransport(): Promise<Transport>;

  /**
   * 创建协议层实例
   */
  protected abstract createProtocol(): Promise<Protocol>;

  /**
   * 子类实现：初始化逻辑
   */
  protected async onInitialize(): Promise<void> {
    // 默认实现：什么都不做
  }

  /**
   * 子类实现：启动逻辑
   */
  protected async onStart(): Promise<void> {
    // 默认实现：什么都不做
  }

  /**
   * 子类实现：停止逻辑
   */
  protected async onStop(): Promise<void> {
    // 默认实现：什么都不做
  }

  /**
   * 子类实现：销毁逻辑
   */
  protected async onDestroy(): Promise<void> {
    // 默认实现：什么都不做
  }
}

export default AbstractLayeredAdapter;