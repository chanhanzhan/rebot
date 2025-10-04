/**
 * 适配器抽象基类
 * 提供适配器的基础实现和统一的生命周期管理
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
} from '../core/type';

/**
 * 适配器统计信息
 */
export interface AdapterStats {
  messagesSent: number;
  messagesReceived: number;
  errors: number;
  uptime: number;
  lastActivity: number;
  connectionAttempts: number;
  successfulConnections: number;
}

/**
 * 适配器工具类
 */
export class AdapterUtils {
  /**
   * 合并配置
   */
  static mergeConfig(
    defaultConfig: Partial<AdapterConfig>,
    userConfig: Partial<AdapterConfig>
  ): AdapterConfig {
    return {
      ...defaultConfig,
      ...userConfig,
      settings: {
        ...defaultConfig.settings,
        ...userConfig.settings
      }
    } as AdapterConfig;
  }

  /**
   * 验证适配器ID
   */
  static isValidAdapterId(id: string): boolean {
    return /^[a-zA-Z0-9_-]+$/.test(id);
  }

  /**
   * 生成适配器ID
   */
  static generateAdapterId(type: string, suffix?: string): AdapterId {
    const timestamp = Date.now().toString(36);
    const random = Math.random().toString(36).substring(2, 7);
    return `${type}_${suffix || timestamp}_${random}`;
  }
}

/**
 * 抽象适配器基类
 */
export abstract class AbstractAdapter extends EventEmitter implements BaseAdapter {
  protected _status: LifecycleStatus = LifecycleStatus.CREATED;
  protected logger: Logger;
  protected eventBus?: EventBus;
  protected dataScopeManager?: DataScopeManager;
  protected dataAccess?: DataAccessAPI;
  protected stats: AdapterStats;
  protected startTime: number = 0;
  protected reconnectAttempts: number = 0;
  protected reconnectTimer?: NodeJS.Timeout;
  protected heartbeatTimer?: NodeJS.Timeout;

  constructor(
    public readonly id: AdapterId,
    public readonly type: string,
    public readonly config: AdapterConfig,
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ) {
    super();
    this.logger = logger.child(`adapter:${type}:${id}`);
    this.eventBus = eventBus;
    this.dataScopeManager = dataScopeManager;

    // 创建数据访问API实例
    if (dataScopeManager) {
      const { DataAccessAPI } = require('../core/data-scope');
      this.dataAccess = new DataAccessAPI(dataScopeManager, this.id);
    }

    // 初始化统计信息
    this.stats = {
      messagesSent: 0,
      messagesReceived: 0,
      errors: 0,
      uptime: 0,
      lastActivity: Date.now(),
      connectionAttempts: 0,
      successfulConnections: 0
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
      this.logger.info('初始化适配器', {
        type: this.type,
        config: this.sanitizeConfig(this.config)
      });

      // 验证配置
      this.validateConfig();

      // 执行子类初始化逻辑
      await this.onInitialize();

      this._status = LifecycleStatus.INITIALIZED;
      this.logger.info('适配器初始化完成');

      await this.eventBus?.emit('adapter:initialized', {
        adapterId: this.id,
        adapter: this
      });

    } catch (error) {
      this._status = LifecycleStatus.ERROR;
      this.stats.errors++;
      this.logger.error('适配器初始化失败', error as Error);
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
      this.stats.connectionAttempts++;
      this.logger.info('启动适配器');

      // 连接适配器
      await this.onConnect();

      // 启动心跳（如果配置）
      this.startHeartbeat();

      // 执行子类启动逻辑
      await this.onStart();

      this._status = LifecycleStatus.RUNNING;
      this.stats.successfulConnections++;
      this.logger.info('适配器启动完成', {
        uptime: this.getUptime()
      });

      await this.eventBus?.emit('adapter:started', {
        adapterId: this.id,
        adapter: this
      });

    } catch (error) {
      this._status = LifecycleStatus.ERROR;
      this.stats.errors++;
      this.logger.error('适配器启动失败', error as Error);

      // 如果配置了自动重连，尝试重连
      if (this.shouldAutoReconnect()) {
        this.scheduleReconnect();
      }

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
      this.logger.info('停止适配器');

      // 清理定时器
      this.stopHeartbeat();
      this.stopReconnect();

      // 执行子类停止逻辑
      await this.onStop();

      // 断开连接
      await this.onDisconnect();

      this._status = LifecycleStatus.STOPPED;
      this.logger.info('适配器已停止', {
        totalUptime: this.getUptime(),
        stats: this.getStats()
      });

      await this.eventBus?.emit('adapter:stopped', {
        adapterId: this.id,
        adapter: this
      });

    } catch (error) {
      this._status = LifecycleStatus.ERROR;
      this.stats.errors++;
      this.logger.error('适配器停止失败', error as Error);
      throw new AdapterError(`停止失败: ${(error as Error).message}`, this.id);
    }
  }

  async destroy(): Promise<void> {
    try {
      this._status = LifecycleStatus.DESTROYING;
      this.logger.info('销毁适配器');

      // 停止适配器（如果还在运行）
      if (this._status === LifecycleStatus.RUNNING) {
        await this.stop();
      }

      // 清理所有定时器
      this.stopHeartbeat();
      this.stopReconnect();

      // 执行子类销毁逻辑
      await this.onDestroy();

      // 移除所有事件监听器
      this.removeAllListeners();

      this._status = LifecycleStatus.DESTROYED;
      this.logger.info('适配器已销毁', {
        finalStats: this.getStats()
      });

      await this.eventBus?.emit('adapter:destroyed', {
        adapterId: this.id,
        adapter: this
      });

    } catch (error) {
      this._status = LifecycleStatus.ERROR;
      this.stats.errors++;
      this.logger.error('适配器销毁失败', error as Error);
      throw new AdapterError(`销毁失败: ${(error as Error).message}`, this.id);
    }
  }

  // ==================== 消息处理 ====================

  async sendMessage(message: Message): Promise<void> {
    if (!this.isConnected()) {
      throw new AdapterError('适配器未连接', this.id);
    }

    try {
      this.logger.debug('发送消息', {
        messageId: message.id,
        type: message.type,
        userId: message.userId
      });

      await this.onSendMessage(message);

      this.stats.messagesSent++;
      this.stats.lastActivity = Date.now();

      this.emit('message:sent', message);
      await this.eventBus?.emit('message:sent', {
        message,
        adapterId: this.id
      });

    } catch (error) {
      this.stats.errors++;
      this.logger.error('发送消息失败', error as Error, {
        messageId: message.id
      });

      await this.eventBus?.emit('message:error', {
        message,
        adapterId: this.id,
        error: error as Error
      });

      throw new AdapterError(`发送消息失败: ${(error as Error).message}`, this.id);
    }
  }

  /**
   * 处理接收到的消息（由子类调用）
   */
  protected async handleReceivedMessage(message: Message): Promise<void> {
    try {
      this.stats.messagesReceived++;
      this.stats.lastActivity = Date.now();

      this.logger.debug('接收到消息', {
        messageId: message.id,
        type: message.type,
        userId: message.userId
      });

      this.emit('message:received', message);
      await this.eventBus?.emit('message:received', {
        message,
        adapterId: this.id
      });

    } catch (error) {
      this.stats.errors++;
      this.logger.error('处理接收消息失败', error as Error, {
        messageId: message.id
      });
    }
  }

  // ==================== 连接管理 ====================

  abstract isConnected(): boolean;

  /**
   * 重新连接
   */
  async reconnect(): Promise<void> {
    this.logger.info('尝试重新连接', {
      attempt: this.reconnectAttempts
    });

    try {
      await this.stop();
      await this.start();
      this.reconnectAttempts = 0;
      this.logger.info('重新连接成功');
    } catch (error) {
      this.reconnectAttempts++;
      this.logger.error('重新连接失败', error as Error, {
        attempts: this.reconnectAttempts
      });
      throw error;
    }
  }

  /**
   * 调度重连
   */
  private scheduleReconnect(): void {
    const maxAttempts = this.config.settings.maxReconnectAttempts || 3;
    if (this.reconnectAttempts >= maxAttempts) {
      this.logger.error('达到最大重连次数，放弃重连', {
        attempts: this.reconnectAttempts
      });
      return;
    }

    const interval = this.config.settings.reconnectInterval || 5000;
    this.logger.info('调度重连', {
      interval,
      attempt: this.reconnectAttempts + 1
    });

    this.reconnectTimer = setTimeout(async () => {
      try {
        await this.reconnect();
      } catch (error) {
        if (this.shouldAutoReconnect()) {
          this.scheduleReconnect();
        }
      }
    }, interval);
  }

  /**
   * 停止重连
   */
  private stopReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
  }

  /**
   * 是否应该自动重连
   */
  private shouldAutoReconnect(): boolean {
    return this.config.settings.autoReconnect === true;
  }

  // ==================== 心跳管理 ====================

  /**
   * 启动心跳
   */
  private startHeartbeat(): void {
    const interval = this.config.settings.heartbeatInterval;
    if (!interval || interval <= 0) {
      return;
    }

    this.logger.debug('启动心跳', { interval });

    this.heartbeatTimer = setInterval(async () => {
      try {
        await this.onHeartbeat();
      } catch (error) {
        this.logger.error('心跳失败', error as Error);
      }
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

  // ==================== 统计和信息 ====================

  /**
   * 获取统计信息
   */
  getStats(): AdapterStats {
    return {
      ...this.stats,
      uptime: this.getUptime()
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
      uptime: this.getUptime(),
      lastActivity: Date.now(),
      connectionAttempts: this.stats.connectionAttempts,
      successfulConnections: this.stats.successfulConnections
    };
  }

  /**
   * 获取运行时间
   */
  getUptime(): number {
    return this.startTime > 0 ? Date.now() - this.startTime : 0;
  }

  /**
   * 获取适配器信息
   */
  getInfo() {
    return {
      id: this.id,
      type: this.type,
      status: this._status,
      config: this.sanitizeConfig(this.config),
      stats: this.getStats(),
      uptime: this.getUptime()
    };
  }

  // ==================== 私有方法 ====================

  /**
   * 验证配置
   */
  private validateConfig(): void {
    if (!this.config.id) {
      throw new AdapterError('适配器ID不能为空', this.id);
    }

    if (!this.config.type) {
      throw new AdapterError('适配器类型不能为空', this.id);
    }

    if (typeof this.config.enabled !== 'boolean') {
      throw new AdapterError('enabled必须为布尔值', this.id);
    }

    if (!this.config.settings || typeof this.config.settings !== 'object') {
      throw new AdapterError('settings必须为对象', this.id);
    }
  }

  /**
   * 清理配置中的敏感信息
   */
  private sanitizeConfig(config: AdapterConfig): any {
    const sanitized = { ...config };
    const sensitiveKeys = ['password', 'token', 'apiKey', 'secret', 'key'];

    const sanitizeObject = (obj: any): any => {
      if (!obj || typeof obj !== 'object') {
        return obj;
      }

      const result = Array.isArray(obj) ? [] : {};
      for (const key in obj) {
        if (sensitiveKeys.some(sk => key.toLowerCase().includes(sk))) {
          result[key] = '***';
        } else if (typeof obj[key] === 'object') {
          result[key] = sanitizeObject(obj[key]);
        } else {
          result[key] = obj[key];
        }
      }
      return result;
    };

    return sanitizeObject(sanitized);
  }

  /**
   * 设置事件处理器
   */
  private setupEventHandlers(): void {
    this.on('error', (error: Error) => {
      this.stats.errors++;
      this.logger.error('适配器错误', error);
    });

    this.on('connected', () => {
      this.logger.info('适配器已连接');
    });

    this.on('disconnected', () => {
      this.logger.info('适配器已断开连接');
    });
  }

  // ==================== 抽象方法（子类必须实现） ====================

  /**
   * 初始化逻辑
   */
  protected abstract onInitialize(): Promise<void>;

  /**
   * 连接逻辑
   */
  protected abstract onConnect(): Promise<void>;

  /**
   * 断开连接逻辑
   */
  protected abstract onDisconnect(): Promise<void>;

  /**
   * 发送消息逻辑
   */
  protected abstract onSendMessage(message: Message): Promise<void>;

  /**
   * 启动逻辑（可选，子类可覆盖）
   */
  protected async onStart(): Promise<void> {
    // 默认实现：什么都不做
  }

  /**
   * 停止逻辑（可选，子类可覆盖）
   */
  protected async onStop(): Promise<void> {
    // 默认实现：什么都不做
  }

  /**
   * 销毁逻辑（可选，子类可覆盖）
   */
  protected async onDestroy(): Promise<void> {
    // 默认实现：什么都不做
  }

  /**
   * 心跳逻辑（可选，子类可覆盖）
   */
  protected async onHeartbeat(): Promise<void> {
    // 默认实现：什么都不做
  }
}

/**
 * 抽象适配器工厂基类
 */
export abstract class AbstractAdapterFactory {
  /**
   * 获取适配器类型
   */
  abstract getType(): string;

  /**
   * 创建适配器实例
   */
  abstract create(
    config: AdapterConfig,
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ): Promise<BaseAdapter>;

  /**
   * 验证配置
   */
  validateConfig(config: AdapterConfig): boolean {
    if (!config.id || !config.type || typeof config.enabled !== 'boolean') {
      return false;
    }

    if (!config.settings || typeof config.settings !== 'object') {
      return false;
    }

    return this.validateSpecificConfig(config);
  }

  /**
   * 验证特定适配器的配置（由子类实现）
   */
  protected abstract validateSpecificConfig(config: AdapterConfig): boolean;

  /**
   * 获取默认配置
   */
  getDefaultConfig(): Partial<AdapterConfig> {
    return {
      enabled: true,
      settings: {
        autoReconnect: false,
        reconnectInterval: 5000,
        maxReconnectAttempts: 3,
        heartbeatInterval: 0,
        timeout: 10000
      }
    };
  }

  /**
   * 获取配置模式
   */
  getConfigSchema(): any {
    return {
      type: 'object',
      properties: {
        id: { type: 'string' },
        type: { type: 'string' },
        enabled: { type: 'boolean' },
        settings: {
          type: 'object',
          properties: {
            autoReconnect: { type: 'boolean' },
            reconnectInterval: { type: 'number' },
            maxReconnectAttempts: { type: 'number' },
            heartbeatInterval: { type: 'number' },
            timeout: { type: 'number' }
          }
        }
      },
      required: ['id', 'type', 'enabled', 'settings']
    };
  }
}

export default AbstractAdapter;


