/**
 * 框架核心管理器
 * 提供完整的框架初始化、生命周期管理和组件协调
 */

import { EventEmitter } from 'events';
import {
  Framework,
  FrameworkConfig,
  FrameworkStats,
  Logger,
  EventBus,
  DatabaseManager,
  MessageHandler,
  PermissionManager,
  WorkerPool,
  BaseAdapter,
  BasePlugin,
  AdapterId,
  PluginId,
  AdapterConfig,
  PluginConfig,
  LifecycleStatus
} from './type';
import { OperationTracker, OperationType } from './tracker';

/**
 * 初始化阶段
 */
export enum InitializationPhase {
  CONFIG = 'config',
  LOGGER = 'logger',
  EVENT_BUS = 'event_bus',
  DATABASE = 'database',
  PERMISSION = 'permission',
  DATA_SCOPE = 'data_scope',
  MESSAGE_HANDLER = 'message_handler',
  ADAPTER_LOADER = 'adapter_loader',
  PLUGIN_LOADER = 'plugin_loader',
  ADAPTERS = 'adapters',
  PLUGINS = 'plugins',
  COMPLETE = 'complete'
}

/**
 * 初始化状态
 */
export interface InitializationStatus {
  phase: InitializationPhase;
  status: 'pending' | 'running' | 'completed' | 'failed';
  progress: number;
  message: string;
  timestamp: number;
  error?: Error;
}

/**
 * 框架管理器实现
 */
export class FrameworkManager extends EventEmitter implements Framework {
  private _status: LifecycleStatus = LifecycleStatus.CREATED;
  private _config!: FrameworkConfig;
  private _logger!: Logger;
  private _eventBus!: EventBus;
  private _database!: DatabaseManager;
  private _messageHandler!: MessageHandler;
  private _permissionManager!: PermissionManager;
  private _workerPool!: WorkerPool;
  private _tracker!: OperationTracker;

  private adapters = new Map<AdapterId, BaseAdapter>();
  private plugins = new Map<PluginId, BasePlugin>();
  
  private initPhases = new Map<InitializationPhase, InitializationStatus>();
  private startTime: number = 0;
  private initializationError?: Error;

  private stats = {
    messagesReceived: 0,
    messagesSent: 0,
    messagesFailed: 0,
    errorsCount: 0
  };

  constructor() {
    super();
    this.initializePhaseTracking();
  }

  // ==================== Getters ====================

  get config(): FrameworkConfig {
    return this._config;
  }

  get logger(): Logger {
    return this._logger;
  }

  get eventBus(): EventBus {
    return this._eventBus;
  }

  get database(): DatabaseManager {
    return this._database;
  }

  get messageHandler(): MessageHandler {
    return this._messageHandler;
  }

  get permissionManager(): PermissionManager {
    return this._permissionManager;
  }

  get workerPool(): WorkerPool {
    return this._workerPool;
  }

  get tracker(): OperationTracker {
    return this._tracker;
  }

  // ==================== 生命周期方法 ====================

  getStatus(): LifecycleStatus {
    return this._status;
  }

  async initialize(): Promise<void> {
    if (this._status !== LifecycleStatus.CREATED) {
      throw new Error(`Framework already initialized: ${this._status}`);
    }

    const operationId = this._tracker?.startOperation(
      OperationType.ADAPTER_INIT,
      'Framework initialization'
    );

    try {
      this._status = LifecycleStatus.INITIALIZING;
      this.emit('framework:initializing');

      // Phase 1: 加载配置
      await this.runPhase(InitializationPhase.CONFIG, async () => {
        const { loadConfig } = await import('../config/loader');
        await loadConfig();
        const { configManager } = await import('../config/config');
        this._config = configManager.getAll() as unknown as FrameworkConfig;
      });

      // Phase 2: 初始化日志
      await this.runPhase(InitializationPhase.LOGGER, async () => {
        const { loadLogger, getLogger } = await import('../logger/loader');
        await loadLogger();
        this._logger = getLogger();
      });

      // Phase 3: 初始化事件总线
      await this.runPhase(InitializationPhase.EVENT_BUS, async () => {
        const { createEventBus } = await import('./event-bus');
        this._eventBus = createEventBus({
          maxListeners: 1000,
          enableWildcard: true,
          enableAsync: true
        }, this._logger);
      });

      // Phase 4: 初始化操作追踪器
      this._tracker = new OperationTracker(this._logger, {
        enabled: true,
        maxOperations: 10000,
        maxMetricsHistory: 100,
        enablePerformanceMetrics: true,
        enableCallbacks: true,
        enableAutoCleanup: true,
        cleanupInterval: 300000,
        operationTimeout: 30000,
        logLevel: 'info'
      });

      // Phase 5: 初始化数据库
      await this.runPhase(InitializationPhase.DATABASE, async () => {
        const { loadDatabase, getDatabaseManager } = await import('../database/loader');
        await loadDatabase(this._logger);
        this._database = getDatabaseManager() as any; // 类型转换以解决接口不匹配
      });

      // Phase 6: 初始化权限管理
      await this.runPhase(InitializationPhase.PERMISSION, async () => {
        const { PermissionManagerImpl } = await import('./permission');
        this._permissionManager = new PermissionManagerImpl(this._logger, this._database);
      });

      // Phase 7: 初始化数据作用域
      await this.runPhase(InitializationPhase.DATA_SCOPE, async () => {
        const { DataScopeManager } = await import('./data-scope');
        const dataScopeManager = new DataScopeManager(
          this._logger,
          this._permissionManager
        );
        await dataScopeManager.initialize();
      });

      // Phase 8: 初始化消息处理
      await this.runPhase(InitializationPhase.MESSAGE_HANDLER, async () => {
        const { initializeMessageHandler } = await import('./message-handler');
        this._messageHandler = initializeMessageHandler(this._logger, this._eventBus);
      });

      // Phase 9: 初始化适配器加载器
      await this.runPhase(InitializationPhase.ADAPTER_LOADER, async () => {
        const { initializeAdapterLoader } = await import('../adapter/loader');
        await initializeAdapterLoader(this._logger, this._eventBus);
      });

      // Phase 10: 初始化插件加载器
      await this.runPhase(InitializationPhase.PLUGIN_LOADER, async () => {
        const { initializePluginLoader } = await import('../plugin/loader');
        await initializePluginLoader(this._logger, this._eventBus);
      });

      this._status = LifecycleStatus.INITIALIZED;
      this.updatePhase(InitializationPhase.COMPLETE, 'completed', 100, 'Framework initialized');
      
      this._logger.info('Framework initialization completed', {
        duration: Date.now() - this.startTime,
        phases: Array.from(this.initPhases.keys())
      });

      this._tracker?.completeOperation(operationId, { success: true });
      this.emit('framework:initialized');

    } catch (error) {
      this._status = LifecycleStatus.ERROR;
      this.initializationError = error as Error;
      this._logger?.error('Framework initialization failed', error as Error);
      
      this._tracker?.failOperation(operationId, error as Error);
      this.emit('framework:error', error);
      
      // 尝试回滚
      await this.rollback();
      throw error;
    }
  }

  async start(): Promise<void> {
    if (this._status !== LifecycleStatus.INITIALIZED) {
      throw new Error(`Cannot start framework in state: ${this._status}`);
    }

    const operationId = this._tracker.startOperation(
      OperationType.ADAPTER_START,
      'Framework start'
    );

    try {
      this._status = LifecycleStatus.STARTING;
      this.startTime = Date.now();
      this._logger.info('Starting framework');

      // 自动启动所有适配器（容错模式）
      await this.runPhase(InitializationPhase.ADAPTERS, async () => {
        const { getAdapterLoader } = await import('../adapter/loader');
        const adapterLoader = getAdapterLoader();
        
        // 先扫描并加载所有适配器模块
        await adapterLoader.loadAllAdapters();
        
        // 自动启动所有适配器
        const adapterResult = await adapterLoader.autoStartAllAdapters();
        
        this._logger.info('适配器自动启动结果', {
          total: adapterResult.started.length + adapterResult.failed.length,
          started: adapterResult.started.length,
          failed: adapterResult.failed.length
        });
        
        // 将启动的适配器添加到框架管理
        for (const adapterId of adapterResult.started) {
          const adapter = adapterLoader.getAdapter(adapterId);
          if (adapter) {
            this.adapters.set(adapterId, adapter);
          }
        }
      });

      // 自动启动所有插件（容错模式）
      await this.runPhase(InitializationPhase.PLUGINS, async () => {
        const { getPluginLoader } = await import('../plugin/loader');
        const pluginLoader = getPluginLoader();
        
        // 先扫描并加载所有插件模块
        await pluginLoader.loadAllPlugins();
        
        // 自动启动所有插件
        const pluginResult = await pluginLoader.autoStartAllPlugins();
        
        this._logger.info('插件自动启动结果', {
          total: pluginResult.started.length + pluginResult.failed.length,
          started: pluginResult.started.length,
          failed: pluginResult.failed.length
        });
        
        // 将启动的插件添加到框架管理
        for (const pluginId of pluginResult.started) {
          const plugin = pluginLoader.getPlugin(pluginId);
          if (plugin) {
            this.plugins.set(pluginId, plugin);
          }
        }
      });

      // 设置事件监听
      this.setupEventListeners();

      this._status = LifecycleStatus.RUNNING;
      this._logger.info('Framework started successfully', {
        uptime: this.getUptime(),
        adapters: this.adapters.size,
        plugins: this.plugins.size
      });

      this._tracker.completeOperation(operationId, { success: true });
      await this._eventBus.emit('framework:started', {
        timestamp: Date.now(),
        stats: this.getStats()
      });

    } catch (error) {
      this._status = LifecycleStatus.ERROR;
      this._logger.error('Framework start failed', error as Error);
      this._tracker.failOperation(operationId, error as Error);
      throw error;
    }
  }

  async stop(): Promise<void> {
    if (this._status !== LifecycleStatus.RUNNING) {
      this._logger.warn('Framework not running, cannot stop');
      return;
    }

    const operationId = this._tracker.startOperation(
      OperationType.ADAPTER_STOP,
      'Framework stop'
    );

    try {
      this._status = LifecycleStatus.STOPPING;
      this._logger.info('Stopping framework');

      // 停止所有插件
      for (const [pluginId, plugin] of this.plugins) {
        try {
          await plugin.stop();
          this._logger.info(`Plugin stopped: ${pluginId}`);
        } catch (error) {
          this._logger.error(`Failed to stop plugin ${pluginId}`, error as Error);
        }
      }

      // 停止所有适配器
      for (const [adapterId, adapter] of this.adapters) {
        try {
          await adapter.stop();
          this._logger.info(`Adapter stopped: ${adapterId}`);
        } catch (error) {
          this._logger.error(`Failed to stop adapter ${adapterId}`, error as Error);
        }
      }

      this._status = LifecycleStatus.STOPPED;
      this._logger.info('Framework stopped');

      this._tracker.completeOperation(operationId, { success: true });
      await this._eventBus.emit('framework:stopped', {
        timestamp: Date.now()
      });

    } catch (error) {
      this._status = LifecycleStatus.ERROR;
      this._logger.error('Framework stop failed', error as Error);
      this._tracker.failOperation(operationId, error as Error);
      throw error;
    }
  }

  async destroy(): Promise<void> {
    const operationId = this._tracker?.startOperation(
      OperationType.ADAPTER_DESTROY,
      'Framework destroy'
    );

    try {
      this._logger?.info('Destroying framework');

      // 停止框架（如果还在运行）
      if (this._status === LifecycleStatus.RUNNING || this._status === LifecycleStatus.STARTING) {
        await this.stop();
      }

      this._status = LifecycleStatus.DESTROYING;

      // 销毁所有插件
      for (const [pluginId, plugin] of this.plugins) {
        try {
          await plugin.destroy();
          this._logger.info(`Plugin destroyed: ${pluginId}`);
        } catch (error) {
          this._logger.error(`Failed to destroy plugin ${pluginId}`, error as Error);
        }
      }
      this.plugins.clear();

      // 销毁所有适配器
      for (const [adapterId, adapter] of this.adapters) {
        try {
          await adapter.destroy();
          this._logger.info(`Adapter destroyed: ${adapterId}`);
        } catch (error) {
          this._logger.error(`Failed to destroy adapter ${adapterId}`, error as Error);
        }
      }
      this.adapters.clear();

      // 关闭数据库
      if (this._database) {
        await this._database.destroy();
      }

      // 清理事件监听
      this.removeAllListeners();
      this._eventBus?.removeAllListeners();

      this._status = LifecycleStatus.DESTROYED;
      this._logger?.info('Framework destroyed');

      this._tracker?.completeOperation(operationId, { success: true });
      this._tracker?.destroy();

    } catch (error) {
      this._status = LifecycleStatus.ERROR;
      this._logger?.error('Framework destroy failed', error as Error);
      this._tracker?.failOperation(operationId, error as Error);
      throw error;
    }
  }

  // ==================== 适配器管理 ====================

  async loadAdapter(config: AdapterConfig): Promise<BaseAdapter> {
    const { getAdapterLoader } = await import('../adapter/loader');
    const adapterLoader = getAdapterLoader();
    
    const adapter = await adapterLoader.createAdapter(config);
    await adapter.initialize();
    await adapter.start();
    
    this.adapters.set(config.id, adapter);
    this._logger.info(`Adapter loaded: ${config.id}`);
    
    await this._eventBus.emit('adapter:loaded', {
      adapterId: config.id,
      adapter
    });
    
    return adapter;
  }

  async unloadAdapter(adapterId: AdapterId): Promise<void> {
    const adapter = this.adapters.get(adapterId);
    if (!adapter) {
      throw new Error(`Adapter not found: ${adapterId}`);
    }

    await adapter.stop();
    await adapter.destroy();
    this.adapters.delete(adapterId);
    
    this._logger.info(`Adapter unloaded: ${adapterId}`);
    await this._eventBus.emit('adapter:unloaded', { adapterId });
  }

  getAdapter(adapterId: AdapterId): BaseAdapter | null {
    return this.adapters.get(adapterId) || null;
  }

  // ==================== 插件管理 ====================

  async loadPlugin(config: PluginConfig): Promise<BasePlugin> {
    const { getPluginLoader } = await import('../plugin/loader');
    const pluginLoader = getPluginLoader();
    
    const plugin = await pluginLoader.createPlugin(config);
    await plugin.initialize();
    await plugin.start();
    
    this.plugins.set(config.id, plugin);
    this._logger.info(`Plugin loaded: ${config.id}`);
    
    await this._eventBus.emit('plugin:loaded', {
      pluginId: config.id,
      plugin
    });
    
    return plugin;
  }

  async unloadPlugin(pluginId: PluginId): Promise<void> {
    const plugin = this.plugins.get(pluginId);
    if (!plugin) {
      throw new Error(`Plugin not found: ${pluginId}`);
    }

    await plugin.stop();
    await plugin.destroy();
    this.plugins.delete(pluginId);
    
    this._logger.info(`Plugin unloaded: ${pluginId}`);
    await this._eventBus.emit('plugin:unloaded', { pluginId });
  }

  async reloadPlugin(pluginId: PluginId): Promise<void> {
    const plugin = this.plugins.get(pluginId);
    if (!plugin) {
      throw new Error(`Plugin not found: ${pluginId}`);
    }

    const config = plugin.config;
    await this.unloadPlugin(pluginId);
    await this.loadPlugin(config);
    
    this._logger.info(`Plugin reloaded: ${pluginId}`);
  }

  getPlugin(pluginId: PluginId): BasePlugin | null {
    return this.plugins.get(pluginId) || null;
  }

  // ==================== 状态和统计 ====================

  isRunning(): boolean {
    return this._status === LifecycleStatus.RUNNING;
  }

  getStats(): FrameworkStats {
    const connectedAdapters = Array.from(this.adapters.values())
      .filter(a => typeof a.isConnected === 'function' && a.isConnected()).length;

    const activePlugins = Array.from(this.plugins.values())
      .filter(p => typeof p.getStatus === 'function' && p.getStatus() === LifecycleStatus.RUNNING).length;

    return {
      uptime: this.getUptime(),
      adapters: {
        total: this.adapters.size,
        connected: connectedAdapters,
        disconnected: this.adapters.size - connectedAdapters
      },
      plugins: {
        total: this.plugins.size,
        active: activePlugins,
        inactive: this.plugins.size - activePlugins
      },
      messages: {
        received: this.stats.messagesReceived,
        sent: this.stats.messagesSent,
        failed: this.stats.messagesFailed
      },
      performance: {
        memoryUsage: process.memoryUsage(),
        workerPool: this._workerPool?.getStats() || {
          activeWorkers: 0,
          idleWorkers: 0,
          queuedTasks: 0,
          completedTasks: 0,
          failedTasks: 0
        }
      }
    };
  }

  getUptime(): number {
    return this.startTime > 0 ? Date.now() - this.startTime : 0;
  }

  getInitializationStatus(): Map<InitializationPhase, InitializationStatus> {
    return new Map(this.initPhases);
  }

  // ==================== 私有方法 ====================

  private initializePhaseTracking(): void {
    const phases = Object.values(InitializationPhase);
    for (const phase of phases) {
      this.initPhases.set(phase, {
        phase,
        status: 'pending',
        progress: 0,
        message: `Waiting to start ${phase}`,
        timestamp: Date.now()
      });
    }
  }

  private async runPhase(
    phase: InitializationPhase,
    handler: () => Promise<void>
  ): Promise<void> {
    this.updatePhase(phase, 'running', 0, `Starting ${phase}`);
    
    try {
      await handler();
      this.updatePhase(phase, 'completed', 100, `${phase} completed`);
    } catch (error) {
      this.updatePhase(phase, 'failed', 0, `${phase} failed`, error as Error);
      throw error;
    }
  }

  private updatePhase(
    phase: InitializationPhase,
    status: 'pending' | 'running' | 'completed' | 'failed',
    progress: number,
    message: string,
    error?: Error
  ): void {
    const phaseStatus: InitializationStatus = {
      phase,
      status,
      progress,
      message,
      timestamp: Date.now(),
      error
    };

    this.initPhases.set(phase, phaseStatus);
    this.emit('phase:update', phaseStatus);
    
    this._logger?.info(`Phase ${phase}: ${status}`, {
      progress,
      message,
      error: error?.message
    });
  }

  private async rollback(): Promise<void> {
    this._logger?.warn('Rolling back framework initialization');
    
    try {
      // 按相反顺序清理已初始化的组件
      const completedPhases = Array.from(this.initPhases.entries())
        .filter(([_, status]) => status.status === 'completed')
        .map(([phase, _]) => phase)
        .reverse();

      for (const phase of completedPhases) {
        try {
          await this.rollbackPhase(phase);
        } catch (error) {
          this._logger?.error(`Failed to rollback phase ${phase}`, error as Error);
        }
      }

      this._logger?.info('Rollback completed');
    } catch (error) {
      this._logger?.error('Rollback failed', error as Error);
    }
  }

  private async rollbackPhase(phase: InitializationPhase): Promise<void> {
    this._logger?.info(`Rolling back phase: ${phase}`);
    
    switch (phase) {
      case InitializationPhase.DATABASE:
        if (this._database) {
          await this._database.destroy();
        }
        break;
      case InitializationPhase.EVENT_BUS:
        if (this._eventBus) {
          this._eventBus.removeAllListeners();
        }
        break;
      // 添加其他阶段的回滚逻辑
    }
  }

  private setupEventListeners(): void {
    // 监听消息事件
    this._eventBus.on('message:received', () => {
      this.stats.messagesReceived++;
    });

    this._eventBus.on('message:sent', () => {
      this.stats.messagesSent++;
    });

    this._eventBus.on('message:error', () => {
      this.stats.messagesFailed++;
    });

    // 监听适配器事件
    this._eventBus.on('adapter:error', (data: any) => {
      this._logger.error('Adapter error', data.error);
      this.stats.errorsCount++;
    });

    // 监听插件事件
    this._eventBus.on('plugin:error', (data: any) => {
      this._logger.error('Plugin error', data.error);
      this.stats.errorsCount++;
    });
  }
}

/**
 * 创建框架管理器实例
 */
export function createFramework(): FrameworkManager {
  return new FrameworkManager();
}

export default FrameworkManager;

