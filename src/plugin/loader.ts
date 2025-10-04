/**
 * 插件加载器
 * 负责动态加载和管理插件模块
 */

import * as path from 'path';
import * as fs from 'fs/promises';
import {
  BasePlugin,
  PluginConfig,
  PluginId,
  Logger,
  EventBus,
  PluginError,
  PluginContext,
  DataScopeManager,
  PermissionManager
} from '../core/type';
import { configManager } from '../config/config';
import { getLogger } from '../logger/loader';
import { getDatabaseManager } from '../database/loader';
import { DataAccessAPI } from '../core/data-scope';

/**
 * 插件消息匹配器
 */
export interface PluginMessageMatcher {
  type: 'regex' | 'exact' | 'contains' | 'startsWith' | 'endsWith';
  pattern: string;
  description?: string;
  flags?: string; // 正则表达式标志
}

/**
 * 插件适配器过滤器
 */
export interface PluginAdapterFilter {
  include?: string[]; // 包含的适配器ID列表，空表示全部
  exclude?: string[]; // 排除的适配器ID列表
}

/**
 * 插件模块信息
 */
export interface PluginModuleInfo {
  name: string;
  version: string;
  description: string;
  author?: string;
  homepage?: string;
  dependencies?: string[];
  supportedFeatures?: string[];
  // 从 package.json rebot 字段读取的扩展信息
  displayName?: string;
  category?: string;
  messageMatchers?: PluginMessageMatcher[];
  adapterFilter?: PluginAdapterFilter;
  permissions?: {
    required?: string[];
    optional?: string[];
  };
}

/**
 * 插件模块接口
 */
export interface PluginModule {
  info: PluginModuleInfo;
  factory: PluginFactory;
  utils?: Record<string, any>;
  types?: Record<string, any>;
}

/**
 * 插件工厂接口
 */
export interface PluginFactory {
  create(config: PluginConfig, context: PluginContext): Promise<BasePlugin>;
  getType(): string;
  validateConfig(config: PluginConfig): boolean;
  getDefaultConfig?(): Partial<PluginConfig>;
  getConfigSchema?(): any;
}

/**
 * 插件模块加载器接口
 */
export interface PluginModuleLoader {
  loadModule(modulePath: string): Promise<PluginModule>;
  unloadModule(moduleType: string): Promise<void>;
  getLoadedModules(): Map<string, PluginModule>;
  isModuleLoaded(moduleType: string): boolean;
}

/**
 * 插件加载器实现
 */
export class PluginLoader implements PluginModuleLoader {
  private loadedModules = new Map<string, PluginModule>();
  private loadedPlugins = new Map<PluginId, BasePlugin>();
  private logger: Logger;
  private eventBus?: EventBus;
  private dataScopeManager?: DataScopeManager;
  private permissionManager?: PermissionManager;
  private pluginsPath: string;

  constructor(
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager,
    permissionManager?: PermissionManager,
    pluginsPath = './plugins'
  ) {
    this.logger = logger.child('plugin-loader');
    this.eventBus = eventBus;
    this.dataScopeManager = dataScopeManager;
    this.permissionManager = permissionManager;
    this.pluginsPath = path.resolve(pluginsPath);
  }

  /**
   * 读取插件的 package.json
   */
  private async loadPackageJson(modulePath: string): Promise<any> {
    try {
      const packagePath = path.join(modulePath, 'package.json');
      const packageExists = await this.fileExists(packagePath);
      
      if (!packageExists) {
        return null;
      }

      const packageContent = await Bun.file(packagePath).text();
      const packageJson = JSON.parse(packageContent);
      
      return packageJson;
    } catch (error) {
      this.logger.warn('读取 package.json 失败', { modulePath, error });
      return null;
    }
  }

  /**
   * 从 package.json 提取插件信息
   */
  private extractModuleInfoFromPackage(packageJson: any, moduleInfo: PluginModuleInfo): PluginModuleInfo {
    const enriched: PluginModuleInfo = { ...moduleInfo };

    if (packageJson) {
      // 基本信息
      enriched.name = packageJson.name || enriched.name;
      enriched.version = packageJson.version || enriched.version;
      enriched.description = packageJson.description || enriched.description;
      enriched.author = packageJson.author || enriched.author;
      enriched.homepage = packageJson.homepage || packageJson.repository?.url || enriched.homepage;

      // rebot 特定配置
      if (packageJson.rebot) {
        const rebotConfig = packageJson.rebot;
        enriched.displayName = rebotConfig.displayName;
        enriched.category = rebotConfig.category;
        enriched.messageMatchers = rebotConfig.messageMatchers;
        enriched.adapterFilter = rebotConfig.adapterFilter;
        enriched.permissions = rebotConfig.permissions;
        
        if (rebotConfig.features) {
          enriched.supportedFeatures = rebotConfig.features;
        }
      }
    }

    return enriched;
  }

  /**
   * 加载插件模块
   */
  async loadModule(modulePath: string): Promise<PluginModule> {
    try {
      this.logger.info('加载插件模块', { modulePath });

      // 读取 package.json
      const packageJson = await this.loadPackageJson(modulePath);

      // 检查main.ts文件
      const mainPath = path.join(modulePath, 'main.ts');
      const mainExists = await this.fileExists(mainPath);

      if (!mainExists) {
        throw new Error(`插件模块缺少main.ts文件: ${mainPath}`);
      }

      // 动态导入模块
      const moduleExports = await import(mainPath);

      if (!moduleExports.default || !moduleExports.default.factory) {
        throw new Error(`插件模块格式错误: ${modulePath}`);
      }

      const pluginModule: PluginModule = moduleExports.default;

      // 从 package.json 丰富模块信息
      pluginModule.info = this.extractModuleInfoFromPackage(packageJson, pluginModule.info);

      // 验证模块信息
      if (!this.validateModuleInfo(pluginModule)) {
        throw new Error(`插件模块信息无效: ${modulePath}`);
      }

      // 缓存模块
      this.loadedModules.set(pluginModule.info.name, pluginModule);

      this.logger.info('插件模块加载成功', {
        name: pluginModule.info.name,
        version: pluginModule.info.version,
        path: modulePath
      });

      return pluginModule;

    } catch (error) {
      this.logger.error('加载插件模块失败', error as Error, { modulePath });
      throw error;
    }
  }

  /**
   * 卸载插件模块
   */
  async unloadModule(moduleType: string): Promise<void> {
    try {
      this.logger.info(`卸载插件模块`, { moduleType });

      // 停止所有使用此模块的插件
      for (const [pluginId, plugin] of this.loadedPlugins) {
        if (plugin.config.id === moduleType) {
          await this.unloadPlugin(pluginId);
        }
      }

      // 移除模块缓存
      this.loadedModules.delete(moduleType);

      this.logger.info(`插件模块卸载成功`, { moduleType });

    } catch (error) {
      this.logger.error(`卸载插件模块失败`, error as Error, { moduleType });
      throw error;
    }
  }

  /**
   * 获取已加载的模块
   */
  getLoadedModules(): Map<string, PluginModule> {
    return new Map(this.loadedModules);
  }

  /**
   * 检查模块是否已加载
   */
  isModuleLoaded(moduleType: string): boolean {
    return this.loadedModules.has(moduleType);
  }

  /**
   * 创建插件实例
   */
  async createPlugin(config: PluginConfig): Promise<BasePlugin> {
    try {
      this.logger.info('创建插件实例', { id: config.id, name: config.name });

      // 检查模块是否已加载
      let module = this.loadedModules.get(config.name);
      if (!module) {
        // 尝试自动加载模块
        const modulePath = path.join(this.pluginsPath, config.name);
        module = await this.loadModule(modulePath);
      }

      // 合并默认配置（如果有）
      if (module.factory.getDefaultConfig) {
        const defaultConfig = module.factory.getDefaultConfig();
        config = { ...defaultConfig, ...config };
      }

      // 验证配置
      if (!module.factory.validateConfig(config)) {
        throw new PluginError('插件配置无效', config.id);
      }

      // 创建插件上下文
      const context = this.createPluginContext(config);

      // 创建插件实例
      const plugin = await module.factory.create(config, context);

      // 缓存插件实例
      this.loadedPlugins.set(config.id, plugin);

      this.logger.info('插件实例创建成功', { 
        id: config.id, 
        name: config.name,
        enabled: config.enabled 
      });

      return plugin;

    } catch (error) {
      this.logger.error('创建插件实例失败', error as Error, {
        id: config.id,
        name: config.name
      });
      throw error;
    }
  }

  /**
   * 卸载插件实例
   */
  async unloadPlugin(pluginId: PluginId): Promise<void> {
    try {
      this.logger.info(`卸载插件实例`, { pluginId });

      const plugin = this.loadedPlugins.get(pluginId);
      if (!plugin) {
        this.logger.warn(`插件实例不存在`, { pluginId });
        return;
      }

      // 停止并销毁插件
      await plugin.stop();
      await plugin.destroy();

      // 移除缓存
      this.loadedPlugins.delete(pluginId);

      this.logger.info(`插件实例卸载成功`, { pluginId });

    } catch (error) {
      this.logger.error(`卸载插件实例失败`, error as Error, { pluginId });
      throw error;
    }
  }

  /**
   * 重新加载插件
   */
  async reloadPlugin(pluginId: PluginId): Promise<void> {
    try {
      this.logger.info(`重新加载插件`, { pluginId });

      const plugin = this.loadedPlugins.get(pluginId);
      if (!plugin) {
        throw new PluginError(`插件不存在`, pluginId);
      }

      const config = plugin.config;

      // 卸载插件
      await this.unloadPlugin(pluginId);

      // 重新创建插件
      await this.createPlugin(config);

      this.logger.info(`插件重新加载成功`, { pluginId });

    } catch (error) {
      this.logger.error(`插件重新加载失败`, error as Error, { pluginId });
      throw error;
    }
  }

  /**
   * 获取插件实例
   */
  getPlugin(pluginId: PluginId): BasePlugin | null {
    return this.loadedPlugins.get(pluginId) || null;
  }

  /**
   * 获取所有插件实例
   */
  getAllPlugins(): Map<PluginId, BasePlugin> {
    return new Map(this.loadedPlugins);
  }

  /**
   * 扫描并加载所有插件模块
   */
  async loadAllPlugins(): Promise<void> {
    try {
      this.logger.info('扫描插件目录', { path: this.pluginsPath });

      const pluginDirs = await this.getPluginDirectories();

      for (const dir of pluginDirs) {
        try {
          await this.loadModule(dir);
        } catch (error) {
          this.logger.warn('跳过无效插件目录', { 
            dir, 
            error: (error as Error).message 
          });
        }
      }

      this.logger.info('插件模块扫描完成', {
        loaded: this.loadedModules.size,
        scanned: pluginDirs.length
      });

    } catch (error) {
      this.logger.error('扫描插件目录失败', error as Error, {
        path: this.pluginsPath
      });
      throw error;
    }
  }

  /**
   * 根据配置启动插件
   */
  async startPlugins(configs: PluginConfig[]): Promise<void> {
    for (const config of configs) {
      if (!config.enabled) {
        this.logger.debug('跳过禁用的插件', { id: config.id, name: config.name });
        continue;
      }

      try {
        const startTime = Date.now();
        const plugin = await this.createPlugin(config);
        await plugin.initialize();
        await plugin.start();
        const duration = Date.now() - startTime;

        this.logger.info('插件启动成功', { 
          id: config.id,
          name: config.name,
          duration
        });

      } catch (error) {
        this.logger.error('插件启动失败', error as Error, { 
          id: config.id,
          name: config.name
        });
        // 继续启动其他插件
      }
    }
  }

  /**
   * 停止所有插件
   */
  async stopAllPlugins(): Promise<void> {
    const plugins = Array.from(this.loadedPlugins.values());

    await Promise.allSettled(
      plugins.map(async (plugin) => {
        try {
          await plugin.stop();
          await plugin.destroy();
        } catch (error) {
          this.logger.error(`停止插件失败`, error as Error, { id: plugin.id });
        }
      })
    );

    this.loadedPlugins.clear();
    this.logger.info(`所有插件已停止`);
  }

  /**
   * 自动启动所有已加载的插件（容错模式）
   * 扫描并启动所有可用的插件，失败时跳过该插件继续运行
   */
  async autoStartAllPlugins(): Promise<{ started: string[]; failed: Array<{ id: string; error: string }> }> {
    const started: string[] = [];
    const failed: Array<{ id: string; error: string }> = [];

    this.logger.info('开始自动启动所有插件', {
      totalModules: this.loadedModules.size
    });

    for (const [moduleType, module] of this.loadedModules.entries()) {
      try {
        // 生成插件ID
        const pluginId = `${moduleType}-auto-${Date.now()}`;
        
        // 创建默认配置
        const defaultConfig = module.factory.getDefaultConfig?.() || {};
        const config: PluginConfig = {
          id: pluginId,
          name: module.info.name,
          version: module.info.version,
          description: module.info.description,
          author: module.info.author,
          enabled: true,
          dependencies: module.info.dependencies || [],
          settings: {
            ...defaultConfig.settings
          }
        };

        this.logger.info(`正在启动插件: ${pluginId}`, { 
          type: moduleType,
          name: module.info.name
        });

        // 创建、初始化并启动插件
        const startTime = Date.now();
        const plugin = await this.createPlugin(config);
        
        // 使用超时保护
        const timeout = 30000; // 30秒超时
        await Promise.race([
          (async () => {
            await plugin.initialize();
            await plugin.start();
          })(),
          new Promise((_, reject) => 
            setTimeout(() => reject(new Error('插件启动超时')), timeout)
          )
        ]);
        
        const duration = Date.now() - startTime;

        started.push(pluginId);
        this.logger.info(`插件启动成功: ${pluginId}`, { duration });

      } catch (error) {
        const errorMsg = (error as Error).message;
        const errorStack = (error as Error).stack;
        failed.push({ id: moduleType, error: errorMsg });
        
        this.logger.warn(`跳过无法启动的插件: ${moduleType}`, {
          error: errorMsg,
          stack: errorStack,
          reason: '将继续启动其他插件'
        });
        
        // 清理失败的插件实例
        try {
          const failedPluginId = Array.from(this.loadedPlugins.keys())
            .find(id => id.includes(moduleType));
          if (failedPluginId) {
            this.logger.debug(`清理失败插件实例: ${failedPluginId}`);
            await this.unloadPlugin(failedPluginId);
          }
        } catch (cleanupError) {
          this.logger.debug('清理失败插件时出错', cleanupError as Error);
        }
      }
    }

    // 输出启动总结
    this.logger.info('插件自动启动完成', {
      total: this.loadedModules.size,
      started: started.length,
      failed: failed.length,
      successRate: `${((started.length / this.loadedModules.size) * 100).toFixed(1)}%`
    });

    if (failed.length > 0) {
      this.logger.warn('以下插件启动失败', {
        failed: failed.map(f => `${f.id}: ${f.error}`)
      });
    }

    // 触发事件
    await this.eventBus?.emit('plugins:auto-start-complete', {
      started,
      failed,
      total: this.loadedModules.size
    });

    return { started, failed };
  }

  // ==================== 私有方法 ====================

  /**
   * 创建插件上下文
   */
  private createPluginContext(config: PluginConfig): PluginContext {
    // 创建数据访问API实例
    const dataAccess = this.dataScopeManager
      ? new DataAccessAPI(this.dataScopeManager as any, config.id)
      : null as any;

    const pluginLogger = this.logger.child(`plugin:${config.id}`);

    return {
      config,
      logger: pluginLogger,
      database: getDatabaseManager() as any,
      eventBus: this.eventBus!,
      messageHandler: null as any, // 将在框架初始化时设置
      permissionManager: this.permissionManager!,
      dataAccess
    };
  }

  /**
   * 检查文件是否存在
   */
  private async fileExists(filePath: string): Promise<boolean> {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 获取插件目录列表
   */
  private async getPluginDirectories(): Promise<string[]> {
    try {
      const entries = await fs.readdir(this.pluginsPath, { withFileTypes: true });
      const directories: string[] = [];

      for (const entry of entries) {
        if (entry.isDirectory() && !entry.name.startsWith('.')) {
          const dirPath = path.join(this.pluginsPath, entry.name);
          const mainPath = path.join(dirPath, 'main.ts');

          if (await this.fileExists(mainPath)) {
            directories.push(dirPath);
          }
        }
      }

      return directories;

    } catch (error) {
      this.logger.warn(`读取插件目录失败`, { error: (error as Error).message });
      return [];
    }
  }

  /**
   * 验证模块信息
   */
  private validateModuleInfo(module: PluginModule): boolean {
    const { info, factory } = module;

    return !!(
      info &&
      info.name &&
      info.version &&
      info.description &&
      factory &&
      typeof factory.create === 'function' &&
      typeof factory.getType === 'function' &&
      typeof factory.validateConfig === 'function'
    );
  }
}

// 全局插件加载器实例
let globalPluginLoader: PluginLoader | null = null;

/**
 * 初始化插件加载器
 */
export function initializePluginLoader(
  logger: Logger,
  eventBus?: EventBus,
  dataScopeManager?: DataScopeManager,
  permissionManager?: PermissionManager
): PluginLoader {
  if (!globalPluginLoader) {
    globalPluginLoader = new PluginLoader(logger, eventBus, dataScopeManager, permissionManager);
  }
  return globalPluginLoader;
}

/**
 * 获取全局插件加载器
 */
export function getPluginLoader(): PluginLoader {
  if (!globalPluginLoader) {
    throw new Error('插件加载器未初始化');
  }
  return globalPluginLoader;
}

/**
 * 加载所有插件（兼容旧接口）
 */
export async function loadAllPlugins(): Promise<void> {
  const loader = getPluginLoader();
  await loader.loadAllPlugins();
}

export default PluginLoader;