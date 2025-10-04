/**
 * 插件基类
 * 提供插件的基础实现和通用功能
 */

import { EventEmitter } from 'events';
import {
  BasePlugin,
  PluginConfig,
  PluginId,
  PluginContext,
  Message,
  CommandMessage,
  LifecycleStatus,
  Logger,
  EventBus,
  PluginError,
  MessageType,
  AdapterId
} from '../core/type';
import type { PluginMessageMatcher, PluginAdapterFilter } from './loader';

/**
 * 抽象插件基类
 */
export abstract class AbstractPlugin extends EventEmitter implements BasePlugin {
  protected status: LifecycleStatus = LifecycleStatus.CREATED;
  protected logger: Logger;
  protected eventBus: EventBus;
  protected startTime: number = 0;
  
  // 消息匹配器和适配器过滤器
  protected messageMatchers?: PluginMessageMatcher[];
  protected adapterFilter?: PluginAdapterFilter;

  constructor(
    public readonly id: PluginId,
    public readonly config: PluginConfig,
    public readonly context: PluginContext
  ) {
    super();
    this.logger = context.logger;
    this.eventBus = context.eventBus;
    
    // 从配置中获取匹配器和过滤器
    if (config.settings) {
      this.messageMatchers = config.settings.messageMatchers;
      this.adapterFilter = config.settings.adapterFilter;
    }
    
    this.setupEventHandlers();
  }

  // ==================== 生命周期方法 ====================

  getStatus(): LifecycleStatus {
    return this.status;
  }

  async initialize(): Promise<void> {
    if (this.status !== LifecycleStatus.CREATED) {
      throw new PluginError(`插件状态错误: ${this.status}`, this.id);
    }

    try {
      this.status = LifecycleStatus.INITIALIZING;
      this.logger.info('初始化插件');

      await this.onInitialize();

      this.status = LifecycleStatus.INITIALIZED;
      this.logger.info('插件初始化完成');

      await this.eventBus.emit('plugin:initialized', {
        pluginId: this.id,
        plugin: this
      });

    } catch (error) {
      this.status = LifecycleStatus.ERROR;
      this.logger.error('插件初始化失败', error as Error);
      throw new PluginError(`插件初始化失败: ${(error as Error).message}`, this.id);
    }
  }

  async start(): Promise<void> {
    if (this.status !== LifecycleStatus.INITIALIZED) {
      throw new PluginError(`插件状态错误: ${this.status}`, this.id);
    }

    try {
      this.status = LifecycleStatus.STARTING;
      this.startTime = Date.now();
      this.logger.info('启动插件');

      await this.onStart();

      this.status = LifecycleStatus.RUNNING;
      this.logger.info('插件启动完成');

      await this.eventBus.emit('plugin:started', {
        pluginId: this.id,
        plugin: this
      });

    } catch (error) {
      this.status = LifecycleStatus.ERROR;
      this.logger.error('插件启动失败', error as Error);
      throw new PluginError(`插件启动失败: ${(error as Error).message}`, this.id);
    }
  }

  async stop(): Promise<void> {
    if (this.status !== LifecycleStatus.RUNNING) {
      this.logger.warn('插件未在运行状态');
      return;
    }

    try {
      this.status = LifecycleStatus.STOPPING;
      this.logger.info('停止插件');

      await this.onStop();

      this.status = LifecycleStatus.STOPPED;
      this.logger.info('插件停止完成');

      await this.eventBus.emit('plugin:stopped', {
        pluginId: this.id,
        plugin: this
      });

    } catch (error) {
      this.status = LifecycleStatus.ERROR;
      this.logger.error('插件停止失败', error as Error);
      throw new PluginError(`插件停止失败: ${(error as Error).message}`, this.id);
    }
  }

  async destroy(): Promise<void> {
    try {
      this.status = LifecycleStatus.DESTROYING;
      this.logger.info('销毁插件');

      if (this.status === LifecycleStatus.RUNNING) {
        await this.stop();
      }

      await this.onDestroy();

      this.status = LifecycleStatus.DESTROYED;
      this.removeAllListeners();
      this.logger.info('插件销毁完成');

      await this.eventBus.emit('plugin:destroyed', {
        pluginId: this.id,
        plugin: this
      });

    } catch (error) {
      this.status = LifecycleStatus.ERROR;
      this.logger.error('插件销毁失败', error as Error);
      throw new PluginError(`插件销毁失败: ${(error as Error).message}`, this.id);
    }
  }

  // ==================== 抽象方法 ====================

  /**
   * 子类需要实现的初始化逻辑
   */
  protected abstract onInitialize(): Promise<void>;

  /**
   * 子类需要实现的启动逻辑
   */
  protected abstract onStart(): Promise<void>;

  /**
   * 子类需要实现的停止逻辑
   */
  protected abstract onStop(): Promise<void>;

  /**
   * 子类需要实现的销毁逻辑
   */
  protected abstract onDestroy(): Promise<void>;

  // ==================== 可选方法 ====================

  /**
   * 处理消息（可选实现）
   */
  async handleMessage?(message: Message): Promise<void>;

  /**
   * 处理命令（可选实现）
   */
  async handleCommand?(command: CommandMessage): Promise<void>;

  /**
   * 重载回调（可选实现）
   */
  async onReload?(): Promise<void>;

  // ==================== 工具方法 ====================

  /**
   * 注册消息处理器
   */
  protected registerMessageHandler(): void {
    if (this.handleMessage) {
      this.context.messageHandler.registerHandler(this.id, this.handleMessage.bind(this));
      this.logger.debug('消息处理器已注册');
    }
  }

  /**
   * 注册命令处理器
   */
  protected registerCommandHandler(command: string): void {
    if (this.handleCommand) {
      this.context.messageHandler.registerCommandHandler(
        command,
        this.id,
        this.handleCommand.bind(this)
      );
      this.logger.debug('命令处理器已注册', { command });
    }
  }

  /**
   * 取消注册消息处理器
   */
  protected unregisterMessageHandler(): void {
    this.context.messageHandler.unregisterHandler(this.id);
    this.logger.debug('消息处理器已取消注册');
  }

  /**
   * 取消注册命令处理器
   */
  protected unregisterCommandHandler(command: string): void {
    this.context.messageHandler.unregisterCommandHandler(command, this.id);
    this.logger.debug('命令处理器已取消注册', { command });
  }

  /**
   * 发送消息到事件总线
   */
  protected async emitEvent(eventName: string, data?: any): Promise<void> {
    await this.eventBus.emit(eventName, {
      pluginId: this.id,
      timestamp: Date.now(),
      ...data
    });
  }

  /**
   * 监听事件
   */
  protected onEvent<T = any>(eventName: string, listener: (data: T) => void | Promise<void>): void {
    this.eventBus.on(eventName, listener);
  }

  /**
   * 获取配置值
   */
  protected getConfig<T = any>(key: string, defaultValue?: T): T {
    const keys = key.split('.');
    let value = this.config.settings;

    for (const k of keys) {
      if (value && typeof value === 'object' && k in value) {
        value = value[k];
      } else {
        return defaultValue as T;
      }
    }

    return value as T;
  }

  /**
   * 设置配置值
   */
  protected setConfig(key: string, value: any): void {
    const keys = key.split('.');
    let target = this.config.settings;

    for (let i = 0; i < keys.length - 1; i++) {
      const k = keys[i];
      if (!target[k] || typeof target[k] !== 'object') {
        target[k] = {};
      }
      target = target[k];
    }

    target[keys[keys.length - 1]] = value;
  }

  /**
   * 获取数据库操作接口
   */
  protected getDatabase() {
    return this.context.database;
  }

  /**
   * 检查权限
   */
  protected async checkPermission(userId: string, resource: string, action: string): Promise<boolean> {
    return this.context.permissionManager.hasPermission(userId, resource, action);
  }

  /**
   * 读取公开数据
   */
  protected async readPublicData(path: string): Promise<any> {
    return this.context.dataAccess.readPublicData(path);
  }

  /**
   * 写入公开数据
   */
  protected async writePublicData(path: string, data: any): Promise<void> {
    return this.context.dataAccess.writePublicData(path, data);
  }

  /**
   * 读取私有数据
   */
  protected async readPrivateData(path: string): Promise<any> {
    return this.context.dataAccess.readPrivateData(path);
  }

  /**
   * 写入私有数据
   */
  protected async writePrivateData(path: string, data: any): Promise<void> {
    return this.context.dataAccess.writePrivateData(path, data);
  }

  /**
   * 请求访问其他插件的私有数据
   */
  protected async requestPrivateDataAccess(
    targetPluginId: string,
    path: string,
    permission: 'read' | 'write' | 'delete' | 'admin',
    reason?: string
  ): Promise<any> {
    return this.context.dataAccess.requestPrivateDataAccess(targetPluginId, path, permission as any, reason);
  }

  // ==================== 消息匹配和适配器过滤 ====================

  /**
   * 检查消息是否匹配插件的匹配器
   */
  protected matchesMessage(message: Message): boolean {
    if (!this.messageMatchers || this.messageMatchers.length === 0) {
      return true; // 没有匹配器，接受所有消息
    }

    const content = message.content;
    
    for (const matcher of this.messageMatchers) {
      try {
        switch (matcher.type) {
          case 'regex':
            const regex = new RegExp(matcher.pattern, matcher.flags || '');
            if (regex.test(content)) {
              return true;
            }
            break;
          
          case 'exact':
            if (content === matcher.pattern) {
              return true;
            }
            break;
          
          case 'contains':
            if (content.includes(matcher.pattern)) {
              return true;
            }
            break;
          
          case 'startsWith':
            if (content.startsWith(matcher.pattern)) {
              return true;
            }
            break;
          
          case 'endsWith':
            if (content.endsWith(matcher.pattern)) {
              return true;
            }
            break;
        }
      } catch (error) {
        this.logger.warn('消息匹配器执行失败', { matcher, error });
      }
    }
    
    return false;
  }

  /**
   * 检查适配器是否在过滤器范围内
   */
  protected matchesAdapter(adapterId: AdapterId): boolean {
    if (!this.adapterFilter) {
      return true; // 没有过滤器，接受所有适配器
    }

    const { include, exclude } = this.adapterFilter;

    // 如果有排除列表，检查是否在排除列表中
    if (exclude && exclude.length > 0) {
      if (exclude.includes(adapterId)) {
        return false;
      }
    }

    // 如果有包含列表（非空），检查是否在包含列表中
    if (include && include.length > 0) {
      return include.includes(adapterId);
    }

    // 没有包含列表或包含列表为空，默认接受
    return true;
  }

  /**
   * 检查消息是否应该由此插件处理
   */
  protected shouldHandleMessage(message: Message, adapterId?: AdapterId): boolean {
    // 检查适配器过滤
    if (adapterId && !this.matchesAdapter(adapterId)) {
      return false;
    }

    // 检查消息匹配
    if (!this.matchesMessage(message)) {
      return false;
    }

    return true;
  }

  /**
   * 转发消息到指定适配器
   */
  protected async forwardMessage(message: Message, targetAdapterId: AdapterId): Promise<void> {
    try {
      this.logger.debug('转发消息', { 
        from: message.metadata?.adapterId, 
        to: targetAdapterId,
        messageId: message.id 
      });

      // 通过事件总线发送转发请求
      await this.eventBus.emit('plugin:forward:message', {
        pluginId: this.id,
        message,
        targetAdapterId,
        timestamp: Date.now()
      });
    } catch (error) {
      this.logger.error('转发消息失败', error as Error, { 
        targetAdapterId,
        messageId: message.id 
      });
      throw error;
    }
  }

  /**
   * 获取运行时间
   */
  getUptime(): number {
    return this.startTime > 0 ? Date.now() - this.startTime : 0;
  }

  /**
   * 获取插件信息
   */
  getInfo() {
    return {
      id: this.id,
      name: this.config.name,
      version: this.config.version,
      description: this.config.description,
      author: this.config.author,
      status: this.status,
      uptime: this.getUptime(),
      enabled: this.config.enabled
    };
  }

  // ==================== 私有方法 ====================

  /**
   * 设置事件处理器
   */
  private setupEventHandlers(): void {
    this.on('error', (error) => {
      this.logger.error('插件内部错误', error);
    });

    // 设置最大监听器数量
    this.setMaxListeners(50);
  }
}

/**
 * 插件工厂基类
 */
export abstract class AbstractPluginFactory {
  /**
   * 获取插件类型
   */
  abstract getType(): string;

  /**
   * 创建插件实例
   */
  abstract create(config: PluginConfig, context: PluginContext): Promise<BasePlugin>;

  /**
   * 验证配置
   */
  validateConfig(config: PluginConfig): boolean {
    if (!config || !config.id || !config.name || !config.version) {
      return false;
    }

    if (typeof config.enabled !== 'boolean') {
      return false;
    }

    return this.validateSpecificConfig(config);
  }

  /**
   * 子类实现的特定配置验证
   */
  protected abstract validateSpecificConfig(config: PluginConfig): boolean;

  /**
   * 获取默认配置
   */
  getDefaultConfig(): Partial<PluginConfig> {
    return {
      enabled: true,
      settings: {}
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
        name: { type: 'string' },
        version: { type: 'string' },
        description: { type: 'string' },
        author: { type: 'string' },
        enabled: { type: 'boolean' },
        dependencies: {
          type: 'array',
          items: { type: 'string' }
        },
        settings: { type: 'object' }
      },
      required: ['id', 'name', 'version', 'enabled']
    };
  }
}

/**
 * 简单插件基类
 * 适用于简单的功能插件
 */
export abstract class SimplePlugin extends AbstractPlugin {
  protected async onInitialize(): Promise<void> {
    // 默认实现：注册消息和命令处理器
    this.registerMessageHandler();

    // 如果有命令配置，注册命令处理器
    const commands = this.getConfig<string[]>('commands', []);
    for (const command of commands) {
      this.registerCommandHandler(command);
    }
  }

  protected async onStart(): Promise<void> {
    // 默认实现：什么都不做
  }

  protected async onStop(): Promise<void> {
    // 默认实现：取消注册处理器
    this.unregisterMessageHandler();

    const commands = this.getConfig<string[]>('commands', []);
    for (const command of commands) {
      this.unregisterCommandHandler(command);
    }
  }

  protected async onDestroy(): Promise<void> {
    // 默认实现：什么都不做
  }
}

/**
 * 插件工具类
 */
export class PluginUtils {
  /**
   * 验证插件ID格式
   */
  static isValidPluginId(id: string): boolean {
    return /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(id);
  }

  /**
   * 生成插件ID
   */
  static generatePluginId(name: string, suffix?: string): PluginId {
    const timestamp = Date.now().toString(36);
    const random = Math.random().toString(36).substr(2, 5);
    return `${name}_${timestamp}_${random}${suffix ? `_${suffix}` : ''}`;
  }

  /**
   * 合并插件配置
   */
  static mergeConfig(defaultConfig: Partial<PluginConfig>, userConfig: Partial<PluginConfig>): PluginConfig {
    return {
      ...defaultConfig,
      ...userConfig,
      settings: {
        ...defaultConfig.settings,
        ...userConfig.settings
      }
    } as PluginConfig;
  }

  /**
   * 验证插件版本
   */
  static isValidVersion(version: string): boolean {
    return /^\d+\.\d+\.\d+(-[a-zA-Z0-9-]+)?$/.test(version);
  }

  /**
   * 比较插件版本
   */
  static compareVersions(version1: string, version2: string): number {
    const v1Parts = version1.split('.').map(Number);
    const v2Parts = version2.split('.').map(Number);

    for (let i = 0; i < Math.max(v1Parts.length, v2Parts.length); i++) {
      const v1Part = v1Parts[i] || 0;
      const v2Part = v2Parts[i] || 0;

      if (v1Part > v2Part) return 1;
      if (v1Part < v2Part) return -1;
    }

    return 0;
  }

  /**
   * 格式化插件错误
   */
  static formatError(error: Error, pluginId: PluginId, context?: string): PluginError {
    return new PluginError(
      `${context ? `[${context}] ` : ''}${error.message}`,
      pluginId,
      { originalError: error, context }
    );
  }
}

export default AbstractPlugin;