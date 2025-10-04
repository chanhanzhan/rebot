/**
 * 组件监控和自动恢复管理器
 * 监控适配器和插件的健康状态，自动恢复出现问题的组件
 */

import { EventEmitter } from 'events';
import {
  Logger,
  EventBus,
  BaseAdapter,
  BasePlugin,
  AdapterId,
  PluginId,
  LifecycleStatus
} from './type';

/**
 * 组件类型
 */
export enum ComponentType {
  ADAPTER = 'adapter',
  PLUGIN = 'plugin'
}

/**
 * 组件健康状态
 */
export enum ComponentHealthStatus {
  HEALTHY = 'healthy',       // 健康
  DEGRADED = 'degraded',     // 降级
  UNHEALTHY = 'unhealthy',   // 不健康
  FAILED = 'failed',         // 失败
  RECOVERING = 'recovering'  // 恢复中
}

/**
 * 组件健康信息
 */
export interface ComponentHealth {
  id: string;
  type: ComponentType;
  status: ComponentHealthStatus;
  lastCheck: number;
  lastActivity: number;
  errorCount: number;
  recoveryAttempts: number;
  uptime: number;
  metadata?: Record<string, any>;
}

/**
 * 监控配置
 */
export interface MonitorConfig {
  checkInterval: number;         // 健康检查间隔（毫秒）
  activityTimeout: number;        // 活动超时时间（毫秒）
  maxErrorCount: number;          // 最大错误数
  maxRecoveryAttempts: number;    // 最大恢复尝试次数
  autoRecover: boolean;           // 是否自动恢复
  recoveryDelay: number;          // 恢复延迟（毫秒）
}

/**
 * 组件监控和自动恢复管理器
 */
export class ComponentMonitor extends EventEmitter {
  private logger: Logger;
  private eventBus: EventBus;
  private config: MonitorConfig;
  private componentHealth = new Map<string, ComponentHealth>();
  private adapters = new Map<AdapterId, BaseAdapter>();
  private plugins = new Map<PluginId, BasePlugin>();
  private monitorTimer?: NodeJS.Timeout;
  private isRunning = false;

  constructor(logger: Logger, eventBus: EventBus, config: Partial<MonitorConfig> = {}) {
    super();
    this.logger = logger.child('component-monitor');
    this.eventBus = eventBus;
    this.config = {
      checkInterval: config.checkInterval || 30000,      // 30秒
      activityTimeout: config.activityTimeout || 300000, // 5分钟
      maxErrorCount: config.maxErrorCount || 5,
      maxRecoveryAttempts: config.maxRecoveryAttempts || 3,
      autoRecover: config.autoRecover !== false,
      recoveryDelay: config.recoveryDelay || 5000        // 5秒
    };
  }

  /**
   * 启动监控
   */
  start(): void {
    if (this.isRunning) {
      this.logger.warn('组件监控已在运行');
      return;
    }

    this.isRunning = true;
    this.logger.info('启动组件监控', {
      checkInterval: this.config.checkInterval,
      autoRecover: this.config.autoRecover
    });

    // 启动定期健康检查
    this.monitorTimer = setInterval(() => {
      this.performHealthCheck().catch(error => {
        this.logger.error('健康检查失败', error);
      });
    }, this.config.checkInterval);

    // 立即执行一次健康检查
    this.performHealthCheck().catch(error => {
      this.logger.error('初始健康检查失败', error);
    });
  }

  /**
   * 停止监控
   */
  stop(): void {
    if (!this.isRunning) {
      return;
    }

    this.isRunning = false;
    if (this.monitorTimer) {
      clearInterval(this.monitorTimer);
      this.monitorTimer = undefined;
    }

    this.logger.info('组件监控已停止');
  }

  /**
   * 注册适配器
   */
  registerAdapter(adapter: BaseAdapter): void {
    this.adapters.set(adapter.id, adapter);
    
    // 初始化健康信息
    this.componentHealth.set(adapter.id, {
      id: adapter.id,
      type: ComponentType.ADAPTER,
      status: ComponentHealthStatus.HEALTHY,
      lastCheck: Date.now(),
      lastActivity: Date.now(),
      errorCount: 0,
      recoveryAttempts: 0,
      uptime: 0
    });

    // 监听适配器事件
    this.setupAdapterListeners(adapter);

    this.logger.debug('注册适配器监控', { id: adapter.id, type: adapter.type });
  }

  /**
   * 注册插件
   */
  registerPlugin(plugin: BasePlugin): void {
    this.plugins.set(plugin.id, plugin);
    
    // 初始化健康信息
    this.componentHealth.set(plugin.id, {
      id: plugin.id,
      type: ComponentType.PLUGIN,
      status: ComponentHealthStatus.HEALTHY,
      lastCheck: Date.now(),
      lastActivity: Date.now(),
      errorCount: 0,
      recoveryAttempts: 0,
      uptime: 0
    });

    // 监听插件事件
    this.setupPluginListeners(plugin);

    this.logger.debug('注册插件监控', { id: plugin.id });
  }

  /**
   * 取消注册组件
   */
  unregister(componentId: string): void {
    this.adapters.delete(componentId);
    this.plugins.delete(componentId);
    this.componentHealth.delete(componentId);
    this.logger.debug('取消注册组件监控', { id: componentId });
  }

  /**
   * 获取所有组件健康状态
   */
  getAllComponentHealth(): ComponentHealth[] {
    return Array.from(this.componentHealth.values());
  }

  /**
   * 获取特定组件健康状态
   */
  getComponentHealth(componentId: string): ComponentHealth | undefined {
    return this.componentHealth.get(componentId);
  }

  /**
   * 获取监控统计
   */
  getStats() {
    const all = this.getAllComponentHealth();
    return {
      total: all.length,
      healthy: all.filter(h => h.status === ComponentHealthStatus.HEALTHY).length,
      degraded: all.filter(h => h.status === ComponentHealthStatus.DEGRADED).length,
      unhealthy: all.filter(h => h.status === ComponentHealthStatus.UNHEALTHY).length,
      failed: all.filter(h => h.status === ComponentHealthStatus.FAILED).length,
      recovering: all.filter(h => h.status === ComponentHealthStatus.RECOVERING).length
    };
  }

  /**
   * 执行健康检查
   */
  private async performHealthCheck(): Promise<void> {
    const now = Date.now();
    
    // 检查所有适配器
    for (const [id, adapter] of this.adapters) {
      await this.checkAdapterHealth(id, adapter, now);
    }

    // 检查所有插件
    for (const [id, plugin] of this.plugins) {
      await this.checkPluginHealth(id, plugin, now);
    }

    // 发送健康报告事件
    await this.eventBus.emit('component-monitor:health-check', {
      stats: this.getStats(),
      components: this.getAllComponentHealth()
    });
  }

  /**
   * 检查适配器健康
   */
  private async checkAdapterHealth(id: AdapterId, adapter: BaseAdapter, now: number): Promise<void> {
    const health = this.componentHealth.get(id);
    if (!health) return;

    health.lastCheck = now;

    try {
      // 检查适配器状态
      const status = adapter.getStatus();
      
      // 判断健康状态
      if (status === LifecycleStatus.ERROR || status === LifecycleStatus.DESTROYED) {
        health.status = ComponentHealthStatus.FAILED;
        health.errorCount++;
        
        this.logger.warn('适配器状态异常', {
          id,
          status,
          errorCount: health.errorCount
        });

        // 尝试恢复
        if (this.config.autoRecover && health.recoveryAttempts < this.config.maxRecoveryAttempts) {
          await this.recoverComponent(id, ComponentType.ADAPTER);
        }
      } else if (status === LifecycleStatus.RUNNING) {
        // 检查连接状态
        if (!adapter.isConnected()) {
          health.status = ComponentHealthStatus.DEGRADED;
          this.logger.warn('适配器未连接', { id });
        } else {
          health.status = ComponentHealthStatus.HEALTHY;
          health.errorCount = 0;
          health.recoveryAttempts = 0;
        }
      } else {
        health.status = ComponentHealthStatus.DEGRADED;
      }

    } catch (error) {
      health.status = ComponentHealthStatus.UNHEALTHY;
      health.errorCount++;
      this.logger.error('检查适配器健康失败', error as Error, { id });
    }
  }

  /**
   * 检查插件健康
   */
  private async checkPluginHealth(id: PluginId, plugin: BasePlugin, now: number): Promise<void> {
    const health = this.componentHealth.get(id);
    if (!health) return;

    health.lastCheck = now;

    try {
      // 检查插件状态
      const status = plugin.getStatus();
      
      // 判断健康状态
      if (status === LifecycleStatus.ERROR || status === LifecycleStatus.DESTROYED) {
        health.status = ComponentHealthStatus.FAILED;
        health.errorCount++;
        
        this.logger.warn('插件状态异常', {
          id,
          status,
          errorCount: health.errorCount
        });

        // 尝试恢复
        if (this.config.autoRecover && health.recoveryAttempts < this.config.maxRecoveryAttempts) {
          await this.recoverComponent(id, ComponentType.PLUGIN);
        }
      } else if (status === LifecycleStatus.RUNNING) {
        health.status = ComponentHealthStatus.HEALTHY;
        health.errorCount = 0;
        health.recoveryAttempts = 0;
      } else {
        health.status = ComponentHealthStatus.DEGRADED;
      }

    } catch (error) {
      health.status = ComponentHealthStatus.UNHEALTHY;
      health.errorCount++;
      this.logger.error('检查插件健康失败', error as Error, { id });
    }
  }

  /**
   * 恢复组件
   */
  private async recoverComponent(componentId: string, type: ComponentType): Promise<void> {
    const health = this.componentHealth.get(componentId);
    if (!health) return;

    health.status = ComponentHealthStatus.RECOVERING;
    health.recoveryAttempts++;

    this.logger.info('尝试恢复组件', {
      id: componentId,
      type,
      attempt: health.recoveryAttempts
    });

    try {
      // 延迟恢复
      await new Promise(resolve => setTimeout(resolve, this.config.recoveryDelay));

      if (type === ComponentType.ADAPTER) {
        const adapter = this.adapters.get(componentId);
        if (adapter) {
          await this.recoverAdapter(adapter);
        }
      } else if (type === ComponentType.PLUGIN) {
        const plugin = this.plugins.get(componentId);
        if (plugin) {
          await this.recoverPlugin(plugin);
        }
      }

      health.status = ComponentHealthStatus.HEALTHY;
      health.errorCount = 0;
      
      this.logger.info('组件恢复成功', { id: componentId, type });
      
      await this.eventBus.emit('component-monitor:recovered', {
        componentId,
        type,
        attempt: health.recoveryAttempts
      });

    } catch (error) {
      health.status = ComponentHealthStatus.FAILED;
      
      this.logger.error('组件恢复失败', error as Error, {
        id: componentId,
        type,
        attempt: health.recoveryAttempts
      });

      await this.eventBus.emit('component-monitor:recovery-failed', {
        componentId,
        type,
        attempt: health.recoveryAttempts,
        error: (error as Error).message
      });

      // 如果达到最大恢复次数，放弃恢复
      if (health.recoveryAttempts >= this.config.maxRecoveryAttempts) {
        this.logger.error('达到最大恢复次数，放弃恢复', {
          id: componentId,
          type,
          maxAttempts: this.config.maxRecoveryAttempts
        });
      }
    }
  }

  /**
   * 恢复适配器
   */
  private async recoverAdapter(adapter: BaseAdapter): Promise<void> {
    const status = adapter.getStatus();

    // 根据状态执行不同的恢复策略
    if (status === LifecycleStatus.ERROR) {
      // 尝试重新初始化和启动
      await adapter.initialize();
      await adapter.start();
    } else if (status === LifecycleStatus.RUNNING && !adapter.isConnected()) {
      // 尝试重新连接
      await adapter.stop();
      await adapter.start();
    }
  }

  /**
   * 恢复插件
   */
  private async recoverPlugin(plugin: BasePlugin): Promise<void> {
    const status = plugin.getStatus();

    // 根据状态执行不同的恢复策略
    if (status === LifecycleStatus.ERROR) {
      // 尝试重新初始化和启动
      await plugin.initialize();
      await plugin.start();
    }
  }

  /**
   * 设置适配器监听器
   */
  private setupAdapterListeners(adapter: BaseAdapter): void {
    // 监听错误事件
    adapter.on('error', (error: Error) => {
      const health = this.componentHealth.get(adapter.id);
      if (health) {
        health.errorCount++;
        this.logger.warn('适配器发生错误', {
          id: adapter.id,
          error: error.message,
          errorCount: health.errorCount
        });
      }
    });

    // 监听消息事件（更新活动时间）
    adapter.on('message:received', () => {
      const health = this.componentHealth.get(adapter.id);
      if (health) {
        health.lastActivity = Date.now();
      }
    });

    adapter.on('message:sent', () => {
      const health = this.componentHealth.get(adapter.id);
      if (health) {
        health.lastActivity = Date.now();
      }
    });
  }

  /**
   * 设置插件监听器
   */
  private setupPluginListeners(plugin: BasePlugin): void {
    // 监听错误事件
    plugin.on('error', (error: Error) => {
      const health = this.componentHealth.get(plugin.id);
      if (health) {
        health.errorCount++;
        this.logger.warn('插件发生错误', {
          id: plugin.id,
          error: error.message,
          errorCount: health.errorCount
        });
      }
    });
  }
}

/**
 * 创建组件监控器
 */
export function createComponentMonitor(
  logger: Logger,
  eventBus: EventBus,
  config?: Partial<MonitorConfig>
): ComponentMonitor {
  return new ComponentMonitor(logger, eventBus, config);
}

export default ComponentMonitor;

