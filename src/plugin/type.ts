import { Lifecycle, Message } from '../core/type';

/**
 * 插件基础接口
 */
export interface Plugin extends Lifecycle {
  /**
   * 获取插件名称
   */
  getName(): string;

  /**
   * 获取插件版本
   */
  getVersion(): string;

  /**
   * 获取插件描述
   */
  getDescription(): string;

  /**
   * 获取插件配置
   */
  getConfig(): Record<string, any>;

  /**
   * 检查插件是否已启用
   */
  isEnabled(): boolean;

  /**
   * 处理消息
   * @param message 消息对象
   */
  handleMessage?(message: Message): Promise<void>;

  /**
   * 获取插件提供的功能函数列表
   */
  getFunctions?(): PluginFunction[];
}

/**
 * 插件函数接口
 */
export interface PluginFunction {
  /**
   * 函数名称
   */
  name: string;

  /**
   * 函数描述
   */
  description: string;

  /**
   * 执行函数
   * @param args 函数参数
   */
  execute(args: any[]): Promise<any>;
}

/**
 * 插件配置接口
 */
export interface PluginConfig {
  /**
   * 插件是否启用
   */
  enabled: boolean;

  /**
   * 插件特定配置
   */
  [key: string]: any;
}

/**
 * 插件元数据接口
 */
export interface PluginMetadata {
  /**
   * 插件名称
   */
  name: string;

  /**
   * 插件版本
   */
  version: string;

  /**
   * 插件描述
   */
  description: string;

  /**
   * 插件依赖
   */
  dependencies?: string[];
}

/**
 * 插件清单接口
 */
export interface PluginManifest {
  /**
   * 插件名称
   */
  name: string;

  /**
   * 插件版本
   */
  version: string;

  /**
   * 插件描述
   */
  description: string;

  /**
   * 插件依赖
   */
  dependencies: {
    [pluginName: string]: string; // 版本要求
  };

  /**
   * 引擎版本要求
   */
  engine: {
    minVersion: string;
    maxVersion: string;
  };
}

/**
 * 插件上下文接口
 */
export interface PluginContext {
  /**
   * 日志记录器
   */
  logger: any;

  /**
   * 配置管理器
   */
  configManager: any;

  /**
   * 数据库管理器
   */
  databaseManager: any;

  /**
   * 事件总线
   */
  eventBus: any;

  /**
   * 发送消息
   * @param message 消息对象
   */
  sendMessage(message: Message): Promise<void>;

  /**
   * 注册事件处理器
   * @param event 事件名称
   * @param handler 事件处理器
   */
  onEvent(event: string, handler: (data: any) => void): void;
}

export default Plugin;