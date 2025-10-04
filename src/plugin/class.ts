import { Plugin, PluginConfig, PluginContext, PluginFunction } from './type';
import { LifecycleStatus } from '../core/type';

/**
 * 抽象插件基类
 * 实现了插件的通用功能和生命周期管理
 */
export abstract class BasePlugin implements Plugin {
  protected name: string;
  protected version: string;
  protected description: string;
  protected config: PluginConfig;
  protected context: PluginContext | null = null;
  protected status: LifecycleStatus = LifecycleStatus.CREATED;

  constructor(name: string, version: string, description: string, config: PluginConfig) {
    this.name = name;
    this.version = version;
    this.description = description;
    this.config = config;
  }

  /**
   * 获取插件名称
   */
  getName(): string {
    return this.name;
  }

  /**
   * 获取插件版本
   */
  getVersion(): string {
    return this.version;
  }

  /**
   * 获取插件描述
   */
  getDescription(): string {
    return this.description;
  }

  /**
   * 获取插件配置
   */
  getConfig(): Record<string, any> {
    return this.config;
  }

  /**
   * 检查插件是否已启用
   */
  isEnabled(): boolean {
    return this.config.enabled || false;
  }

  /**
   * 获取插件状态
   */
  getStatus(): LifecycleStatus {
    return this.status;
  }

  /**
   * 设置插件上下文
   * @param context 插件上下文
   */
  setContext(context: PluginContext): void {
    this.context = context;
  }

  /**
   * 初始化插件
   */
  async initialize(): Promise<void> {
    if (this.status !== LifecycleStatus.CREATED) {
      throw new Error('插件状态异常，无法初始化');
    }

    this.status = LifecycleStatus.INITIALIZING;
    this.context?.logger?.info(`插件 ${this.name} 初始化中`);

    try {
      await this.doInitialize();
      this.status = LifecycleStatus.INITIALIZED;
      this.context?.logger?.info(`插件 ${this.name} 初始化完成`);
    } catch (error) {
      this.status = LifecycleStatus.CREATED;
      this.context?.logger?.error(`插件 ${this.name} 初始化失败:`, error);
      throw error;
    }
  }

  /**
   * 子类实现具体的初始化逻辑
   */
  protected abstract doInitialize(): Promise<void>;

  /**
   * 销毁插件
   */
  async destroy(): Promise<void> {
    if (this.status !== LifecycleStatus.INITIALIZED) {
      throw new Error('插件状态异常，无法销毁');
    }

    this.status = LifecycleStatus.DESTROYING;
    this.context?.logger?.info(`插件 ${this.name} 销毁中`);

    try {
      await this.doDestroy();
      this.status = LifecycleStatus.DESTROYED;
      this.context?.logger?.info(`插件 ${this.name} 销毁完成`);
    } catch (error) {
      this.status = LifecycleStatus.INITIALIZED;
      this.context?.logger?.error(`插件 ${this.name} 销毁失败:`, error);
      throw error;
    }
  }

  /**
   * 子类实现具体的销毁逻辑
   */
  protected abstract doDestroy(): Promise<void>;

  /**
   * 重新加载插件
   */
  async reload(): Promise<void> {
    this.context?.logger?.info(`插件 ${this.name} 重新加载中`);

    try {
      // 销毁插件
      if (this.status === LifecycleStatus.INITIALIZED) {
        await this.destroy();
      }

      // 重新初始化插件
      await this.initialize();

      this.context?.logger?.info(`插件 ${this.name} 重新加载完成`);
    } catch (error) {
      this.context?.logger?.error(`插件 ${this.name} 重新加载失败:`, error);
      throw error;
    }
  }

  /**
   * 获取插件提供的功能函数列表
   */
  getFunctions?(): PluginFunction[] {
    // 默认实现返回空数组
    return [];
  }
}