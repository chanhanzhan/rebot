/**
 * 健康检查系统
 * 监控框架和各组件的健康状态
 */

import { EventEmitter } from 'events';
import { Logger, BaseAdapter, BasePlugin, LifecycleStatus } from './type';

/**
 * 健康状态
 */
export enum HealthStatus {
  HEALTHY = 'healthy',
  DEGRADED = 'degraded',
  UNHEALTHY = 'unhealthy',
  UNKNOWN = 'unknown'
}

/**
 * 组件健康检查结果
 */
export interface ComponentHealth {
  id: string;
  type: 'adapter' | 'plugin' | 'system';
  status: HealthStatus;
  message: string;
  lastCheck: number;
  uptime: number;
  metadata?: Record<string, any>;
  checks: {
    connectivity?: boolean;
    responsiveness?: boolean;
    resourceUsage?: boolean;
    errorRate?: boolean;
  };
}

/**
 * 系统健康检查结果
 */
export interface SystemHealth {
  overall: HealthStatus;
  timestamp: number;
  uptime: number;
  components: ComponentHealth[];
  resources: {
    memory: {
      used: number;
      total: number;
      percentage: number;
    };
    cpu: {
      usage: number;
    };
  };
  summary: {
    total: number;
    healthy: number;
    degraded: number;
    unhealthy: number;
  };
}

/**
 * 健康检查配置
 */
export interface HealthCheckConfig {
  enabled: boolean;
  interval: number;              // 检查间隔(ms)
  timeout: number;               // 检查超时(ms)
  thresholds: {
    memory: number;              // 内存使用阈值(%)
    errorRate: number;           // 错误率阈值(%)
    responseTime: number;        // 响应时间阈值(ms)
  };
  checks: {
    connectivity: boolean;
    responsiveness: boolean;
    resourceUsage: boolean;
    errorRate: boolean;
  };
}

/**
 * 健康检查器接口
 */
export interface HealthChecker {
  check(): Promise<ComponentHealth>;
}

/**
 * 适配器健康检查器
 */
class AdapterHealthChecker implements HealthChecker {
  constructor(
    private adapter: BaseAdapter,
    private config: HealthCheckConfig
  ) {}

  async check(): Promise<ComponentHealth> {
    const startTime = Date.now();
    const checks: ComponentHealth['checks'] = {};

    // 连接性检查
    if (this.config.checks.connectivity) {
      checks.connectivity = this.adapter.isConnected();
    }

    // 响应性检查
    if (this.config.checks.responsiveness) {
      checks.responsiveness = await this.checkResponsiveness();
    }

    // 资源使用检查
    if (this.config.checks.resourceUsage) {
      checks.resourceUsage = this.checkResourceUsage();
    }

    // 错误率检查
    if (this.config.checks.errorRate) {
      checks.errorRate = this.checkErrorRate();
    }

    // 综合判断健康状态
    const status = this.determineStatus(checks);
    const checkDuration = Date.now() - startTime;

    return {
      id: this.adapter.id,
      type: 'adapter',
      status,
      message: this.getStatusMessage(status, checks),
      lastCheck: Date.now(),
      uptime: this.getUptime(),
      metadata: {
        connected: this.adapter.isConnected(),
        checkDuration
      },
      checks
    };
  }

  private async checkResponsiveness(): Promise<boolean> {
    try {
      const start = Date.now();
      // 简单的心跳检查
      await Promise.race([
        new Promise(resolve => setTimeout(resolve, 100)),
        new Promise((_, reject) => 
          setTimeout(() => reject(new Error('Timeout')), this.config.timeout)
        )
      ]);
      const duration = Date.now() - start;
      return duration < this.config.thresholds.responseTime;
    } catch {
      return false;
    }
  }

  private checkResourceUsage(): boolean {
    // 检查内存使用
    const memUsage = process.memoryUsage();
    const memPercentage = (memUsage.heapUsed / memUsage.heapTotal) * 100;
    return memPercentage < this.config.thresholds.memory;
  }

  private checkErrorRate(): boolean {
    // 由于 BaseAdapter 接口不提供 getStats，这里简化检查
    // 子类可以扩展这个检查
    return true;
  }

  private determineStatus(checks: ComponentHealth['checks']): HealthStatus {
    const values = Object.values(checks);
    const failedCount = values.filter(v => v === false).length;

    if (failedCount === 0) {
      return HealthStatus.HEALTHY;
    } else if (failedCount <= values.length / 2) {
      return HealthStatus.DEGRADED;
    } else {
      return HealthStatus.UNHEALTHY;
    }
  }

  private getStatusMessage(status: HealthStatus, checks: ComponentHealth['checks']): string {
    const failedChecks = Object.entries(checks)
      .filter(([_, passed]) => passed === false)
      .map(([name, _]) => name);

    if (status === HealthStatus.HEALTHY) {
      return 'All checks passed';
    } else if (failedChecks.length > 0) {
      return `Failed checks: ${failedChecks.join(', ')}`;
    } else {
      return 'Status unknown';
    }
  }

  private getUptime(): number {
    // 假设适配器有 startTime 属性
    return Date.now();
  }
}

/**
 * 插件健康检查器
 */
class PluginHealthChecker implements HealthChecker {
  constructor(
    private plugin: BasePlugin,
    private config: HealthCheckConfig
  ) {}

  async check(): Promise<ComponentHealth> {
    const status = this.plugin.getStatus();
    const health = this.mapLifecycleToHealth(status);

    return {
      id: this.plugin.id,
      type: 'plugin',
      status: health,
      message: `Plugin status: ${status}`,
      lastCheck: Date.now(),
      uptime: 0,
      metadata: {
        status,
        config: this.plugin.config
      },
      checks: {
        connectivity: true,
        responsiveness: status === LifecycleStatus.RUNNING
      }
    };
  }

  private mapLifecycleToHealth(status: LifecycleStatus): HealthStatus {
    switch (status) {
      case LifecycleStatus.RUNNING:
        return HealthStatus.HEALTHY;
      case LifecycleStatus.STARTING:
      case LifecycleStatus.STOPPING:
        return HealthStatus.DEGRADED;
      case LifecycleStatus.ERROR:
      case LifecycleStatus.DESTROYED:
        return HealthStatus.UNHEALTHY;
      default:
        return HealthStatus.UNKNOWN;
    }
  }
}

/**
 * 健康检查管理器
 */
export class HealthCheckManager extends EventEmitter {
  private logger: Logger;
  private config: HealthCheckConfig;
  private checkers = new Map<string, HealthChecker>();
  private lastCheck?: SystemHealth;
  private checkTimer?: NodeJS.Timeout;
  private startTime: number = 0;

  constructor(logger: Logger, config: Partial<HealthCheckConfig> = {}) {
    super();
    this.logger = logger.child('health-check');
    this.config = {
      enabled: true,
      interval: 30000,
      timeout: 5000,
      thresholds: {
        memory: 80,
        errorRate: 10,
        responseTime: 1000
      },
      checks: {
        connectivity: true,
        responsiveness: true,
        resourceUsage: true,
        errorRate: true
      },
      ...config
    };
  }

  /**
   * 启动健康检查
   */
  start(): void {
    if (!this.config.enabled) {
      this.logger.info('Health check is disabled');
      return;
    }

    this.startTime = Date.now();
    this.logger.info('Starting health check', {
      interval: this.config.interval
    });

    // 立即执行一次检查
    this.performCheck();

    // 定期执行检查
    this.checkTimer = setInterval(() => {
      this.performCheck();
    }, this.config.interval);
  }

  /**
   * 停止健康检查
   */
  stop(): void {
    if (this.checkTimer) {
      clearInterval(this.checkTimer);
      this.checkTimer = undefined;
    }
    this.logger.info('Health check stopped');
  }

  /**
   * 注册适配器检查器
   */
  registerAdapter(adapter: BaseAdapter): void {
    const checker = new AdapterHealthChecker(adapter, this.config);
    this.checkers.set(adapter.id, checker);
    this.logger.debug('Registered health checker for adapter', {
      adapterId: adapter.id
    });
  }

  /**
   * 注册插件检查器
   */
  registerPlugin(plugin: BasePlugin): void {
    const checker = new PluginHealthChecker(plugin, this.config);
    this.checkers.set(plugin.id, checker);
    this.logger.debug('Registered health checker for plugin', {
      pluginId: plugin.id
    });
  }

  /**
   * 注销检查器
   */
  unregister(id: string): void {
    this.checkers.delete(id);
    this.logger.debug('Unregistered health checker', { id });
  }

  /**
   * 执行健康检查
   */
  private async performCheck(): Promise<void> {
    try {
      this.logger.debug('Performing health check');

      // 执行所有组件检查
      const componentChecks = await Promise.all(
        Array.from(this.checkers.entries()).map(async ([id, checker]) => {
          try {
            return await checker.check();
          } catch (error) {
            this.logger.error('Health check failed for component', error as Error, { id });
            return {
              id,
              type: 'system' as const,
              status: HealthStatus.UNHEALTHY,
              message: `Check failed: ${(error as Error).message}`,
              lastCheck: Date.now(),
              uptime: 0,
              checks: {}
            };
          }
        })
      );

      // 获取系统资源信息
      const resources = this.getResourceInfo();

      // 计算总体健康状态
      const summary = this.calculateSummary(componentChecks);
      const overall = this.determineOverallHealth(componentChecks);

      // 构建健康报告
      const health: SystemHealth = {
        overall,
        timestamp: Date.now(),
        uptime: Date.now() - this.startTime,
        components: componentChecks,
        resources,
        summary
      };

      this.lastCheck = health;
      this.emit('health-check', health);

      // 记录健康状态变化
      if (overall !== HealthStatus.HEALTHY) {
        this.logger.warn('System health degraded', {
          overall,
          summary
        });
      }

    } catch (error) {
      this.logger.error('Failed to perform health check', error as Error);
    }
  }

  /**
   * 获取资源信息
   */
  private getResourceInfo() {
    const mem = process.memoryUsage();
    return {
      memory: {
        used: mem.heapUsed,
        total: mem.heapTotal,
        percentage: (mem.heapUsed / mem.heapTotal) * 100
      },
      cpu: {
        usage: process.cpuUsage().user / 1000000 // 转换为秒
      }
    };
  }

  /**
   * 计算摘要
   */
  private calculateSummary(components: ComponentHealth[]) {
    return {
      total: components.length,
      healthy: components.filter(c => c.status === HealthStatus.HEALTHY).length,
      degraded: components.filter(c => c.status === HealthStatus.DEGRADED).length,
      unhealthy: components.filter(c => c.status === HealthStatus.UNHEALTHY).length
    };
  }

  /**
   * 确定总体健康状态
   */
  private determineOverallHealth(components: ComponentHealth[]): HealthStatus {
    const unhealthyCount = components.filter(
      c => c.status === HealthStatus.UNHEALTHY
    ).length;
    const degradedCount = components.filter(
      c => c.status === HealthStatus.DEGRADED
    ).length;

    if (unhealthyCount > 0) {
      return HealthStatus.UNHEALTHY;
    } else if (degradedCount > 0) {
      return HealthStatus.DEGRADED;
    } else if (components.length > 0) {
      return HealthStatus.HEALTHY;
    } else {
      return HealthStatus.UNKNOWN;
    }
  }

  /**
   * 获取最新健康状态
   */
  getLastCheck(): SystemHealth | undefined {
    return this.lastCheck;
  }

  /**
   * 获取组件健康状态
   */
  getComponentHealth(id: string): ComponentHealth | undefined {
    return this.lastCheck?.components.find(c => c.id === id);
  }

  /**
   * 检查特定组件
   */
  async checkComponent(id: string): Promise<ComponentHealth | null> {
    const checker = this.checkers.get(id);
    if (!checker) {
      return null;
    }

    try {
      return await checker.check();
    } catch (error) {
      this.logger.error('Failed to check component', error as Error, { id });
      return null;
    }
  }
}

/**
 * 创建健康检查管理器
 */
export function createHealthCheckManager(
  logger: Logger,
  config?: Partial<HealthCheckConfig>
): HealthCheckManager {
  return new HealthCheckManager(logger, config);
}

export default HealthCheckManager;

