import * as fs from 'fs';
import * as path from 'path';
import { Logger } from './type';
import { OperationTracker, OperationType } from './tracker';

/**
 * 模块类型枚举
 */
export enum ModuleType {
  PLUGIN = 'plugin',
  ADAPTER = 'adapter',
  EXTENSION = 'extension'
}

/**
 * 模块状态枚举
 */
export enum ModuleStatus {
  UNLOADED = 'unloaded',
  LOADING = 'loading',
  LOADED = 'loaded',
  ERROR = 'error',
  DISABLED = 'disabled'
}

/**
 * 模块信息接口
 */
export interface ModuleInfo {
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  type: ModuleType;
  main: string;
  dependencies: Record<string, string>;
  optionalDependencies: Record<string, string>;
  config: Record<string, any>;
  status: ModuleStatus;
  path: string;
  loadedAt?: Date;
  error?: Error;
}

/**
 * 模块加载器配置接口
 */
export interface ModuleLoaderConfig {
  pluginsDir: string;
  adaptersDir: string;
  extensionsDir: string;
  enabledModules?: string[];
  disabledModules?: string[];
  autoLoad?: boolean;
  hotReload?: boolean;
}

/**
 * 模块依赖接口
 */
export interface ModuleDependency {
  name: string;
  version: string;
  required: boolean;
  loaded: boolean;
}

/**
 * 模块加载器类
 */
export class ModuleLoader {
  private static instance: ModuleLoader;
  private logger: Logger;
  private tracker: OperationTracker;
  private config: ModuleLoaderConfig;
  private modules: Map<string, ModuleInfo> = new Map();
  private loadedModules: Map<string, any> = new Map();
  private watchers: Map<string, fs.FSWatcher> = new Map();

  private constructor(logger: Logger, tracker: OperationTracker, config: ModuleLoaderConfig) {
    this.logger = logger.child('module-loader');
    this.tracker = tracker;
    this.config = {
      autoLoad: true,
      hotReload: false,
      ...config
    };
  }

  /**
   * 获取模块加载器实例
   */
  public static getInstance(
    logger: Logger,
    tracker: OperationTracker,
    config: ModuleLoaderConfig
  ): ModuleLoader {
    if (!ModuleLoader.instance) {
      ModuleLoader.instance = new ModuleLoader(logger, tracker, config);
    }
    return ModuleLoader.instance;
  }

  /**
   * 初始化模块加载器
   */
  public async initialize(): Promise<void> {
    const operationId = this.tracker.startOperation(
      OperationType.PLUGIN_LOAD,
      'ModuleLoader',
      'initialize'
    );

    try {
      // 扫描所有模块
      await this.scanModules();

      // 如果启用了自动加载，加载所有启用的模块
      if (this.config.autoLoad) {
        await this.loadEnabledModules();
      }

      // 如果启用了热重载，设置文件监听
      if (this.config.hotReload) {
        this.setupHotReload();
      }

      this.logger.info(`模块加载器已初始化，发现 ${this.modules.size} 个模块`);
      this.tracker.endOperation(operationId, 'success');
    } catch (error) {
      this.logger.error('模块加载器初始化失败:', error);
      this.tracker.endOperation(operationId, 'error', error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }

  /**
   * 扫描所有模块
   */
  public async scanModules(): Promise<void> {
    this.modules.clear();

    // 扫描插件
    await this.scanModulesInDirectory(this.config.pluginsDir, ModuleType.PLUGIN);

    // 扫描适配器
    await this.scanModulesInDirectory(this.config.adaptersDir, ModuleType.ADAPTER);

    // 扫描扩展
    await this.scanModulesInDirectory(this.config.extensionsDir, ModuleType.EXTENSION);

    this.logger.info(`模块扫描完成，发现 ${this.modules.size} 个模块`);
  }

  /**
   * 扫描指定目录中的模块
   */
  private async scanModulesInDirectory(directory: string, type: ModuleType): Promise<void> {
    if (!fs.existsSync(directory)) {
      this.logger.warn(`目录不存在: ${directory}`);
      return;
    }

    try {
      const entries = await fs.promises.readdir(directory, { withFileTypes: true });

      for (const entry of entries) {
        if (entry.isDirectory()) {
          const modulePath = path.join(directory, entry.name);
          const packageJsonPath = path.join(modulePath, 'package.json');

          if (fs.existsSync(packageJsonPath)) {
            try {
              const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
              const moduleId = `${type}:${entry.name}`;

              // 检查模块是否被禁用
              let status = ModuleStatus.UNLOADED;
              if (this.config.disabledModules?.includes(moduleId)) {
                status = ModuleStatus.DISABLED;
              }

              const moduleInfo: ModuleInfo = {
                id: moduleId,
                name: packageJson.name || entry.name,
                version: packageJson.version || '0.0.0',
                description: packageJson.description || '',
                author: packageJson.author || '',
                type,
                main: packageJson.main || 'index.js',
                dependencies: packageJson.dependencies || {},
                optionalDependencies: packageJson.optionalDependencies || {},
                config: packageJson.config || {},
                status,
                path: modulePath
              };

              this.modules.set(moduleId, moduleInfo);
              this.logger.debug(`发现模块: ${moduleId} (${moduleInfo.version})`);
            } catch (error) {
              this.logger.error(`解析模块 ${entry.name} 的 package.json 失败:`, error);
            }
          }
        }
      }
    } catch (error) {
      this.logger.error(`扫描目录 ${directory} 失败:`, error);
    }
  }

  /**
   * 加载所有启用的模块
   */
  public async loadEnabledModules(): Promise<void> {
    const enabledModules = Array.from(this.modules.values()).filter(
      module => module.status === ModuleStatus.UNLOADED
    );

    // 按依赖关系排序
    const sortedModules = this.sortModulesByDependencies(enabledModules);

    for (const moduleInfo of sortedModules) {
      try {
        await this.loadModule(moduleInfo.id);
      } catch (error) {
        this.logger.error(`加载模块 ${moduleInfo.id} 失败:`, error);
      }
    }
  }

  /**
   * 按依赖关系排序模块
   */
  private sortModulesByDependencies(modules: ModuleInfo[]): ModuleInfo[] {
    const sorted: ModuleInfo[] = [];
    const visited = new Set<string>();
    const visiting = new Set<string>();

    const visit = (moduleInfo: ModuleInfo) => {
      if (visiting.has(moduleInfo.id)) {
        throw new Error(`检测到循环依赖: ${moduleInfo.id}`);
      }

      if (visited.has(moduleInfo.id)) {
        return;
      }

      visiting.add(moduleInfo.id);

      // 处理依赖
      for (const depName of Object.keys(moduleInfo.dependencies)) {
        const depModule = modules.find(m => m.name === depName);
        if (depModule) {
          visit(depModule);
        }
      }

      visiting.delete(moduleInfo.id);
      visited.add(moduleInfo.id);
      sorted.push(moduleInfo);
    };

    for (const moduleInfo of modules) {
      if (!visited.has(moduleInfo.id)) {
        visit(moduleInfo);
      }
    }

    return sorted;
  }

  /**
   * 加载模块
   */
  public async loadModule(id: string): Promise<any> {
    const operationId = this.tracker.startOperation(
      OperationType.PLUGIN_LOAD,
      'ModuleLoader',
      id
    );

    try {
      // 检查模块是否已加载
      if (this.loadedModules.has(id)) {
        this.tracker.endOperation(operationId, 'success');
        return this.loadedModules.get(id);
      }

      // 获取模块信息
      const moduleInfo = this.modules.get(id);
      if (!moduleInfo) {
        const error = new Error(`模块不存在: ${id}`);
        this.tracker.endOperation(operationId, 'error', error);
        throw error;
      }

      // 检查模块状态
      if (moduleInfo.status === ModuleStatus.DISABLED) {
        const error = new Error(`模块已禁用: ${id}`);
        this.tracker.endOperation(operationId, 'error', error);
        throw error;
      }

      // 更新状态为加载中
      moduleInfo.status = ModuleStatus.LOADING;

      // 检查依赖
      await this.checkDependencies(moduleInfo);

      // 加载模块
      const modulePath = path.join(moduleInfo.path, moduleInfo.main);
      this.logger.debug(`加载模块: ${id} (${modulePath})`);

      let exportedModule: any;

      try {
        // 清除模块缓存
        delete require.cache[require.resolve(modulePath)];

        // 加载模块
        exportedModule = require(modulePath);

        // 如果是ES模块，获取default导出
        if (exportedModule && exportedModule.default) {
          exportedModule = exportedModule.default;
        }

        // 缓存模块
        this.loadedModules.set(id, exportedModule);

        // 更新模块状态
        moduleInfo.status = ModuleStatus.LOADED;
        moduleInfo.loadedAt = new Date();
        moduleInfo.error = undefined;

        this.logger.info(`模块加载成功: ${id}`);
        this.tracker.endOperation(operationId, 'success');

        return exportedModule;
      } catch (error) {
        // 更新模块状态
        moduleInfo.status = ModuleStatus.ERROR;
        moduleInfo.error = error instanceof Error ? error : new Error(String(error));

        this.logger.error(`加载模块 ${id} 失败:`, error);
        this.tracker.endOperation(operationId, 'error', error instanceof Error ? error : new Error(String(error)));
        throw error;
      }
    } catch (error) {
      this.tracker.endOperation(operationId, 'error', error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }

  /**
   * 卸载模块
   */
  public async unloadModule(id: string): Promise<boolean> {
    const operationId = this.tracker.startOperation(
      OperationType.PLUGIN_UNLOAD,
      'ModuleLoader',
      id
    );

    try {
      // 检查模块是否已加载
      if (!this.loadedModules.has(id)) {
        this.tracker.endOperation(operationId, 'success');
        return false;
      }

      // 获取模块信息
      const moduleInfo = this.modules.get(id);
      if (moduleInfo) {
        // 更新模块状态
        moduleInfo.status = ModuleStatus.UNLOADED;
        moduleInfo.loadedAt = undefined;
        moduleInfo.error = undefined;
      }

      // 从缓存中移除模块
      this.loadedModules.delete(id);

      // 清除Node.js模块缓存
      if (moduleInfo) {
        const modulePath = path.join(moduleInfo.path, moduleInfo.main);
        try {
          const resolvedPath = require.resolve(modulePath);
          if (require.cache[resolvedPath]) {
            delete require.cache[resolvedPath];
          }
        } catch (error) {
          // 忽略解析错误
        }
      }

      this.logger.info(`模块卸载成功: ${id}`);
      this.tracker.endOperation(operationId, 'success');
      return true;
    } catch (error) {
      this.logger.error(`卸载模块 ${id} 失败:`, error);
      this.tracker.endOperation(operationId, 'error', error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }

  /**
   * 重新加载模块
   */
  public async reloadModule(id: string): Promise<any> {
    await this.unloadModule(id);
    return await this.loadModule(id);
  }

  /**
   * 检查模块依赖
   */
  private async checkDependencies(moduleInfo: ModuleInfo): Promise<void> {
    const dependencies = moduleInfo.dependencies || {};
    const optionalDependencies = moduleInfo.optionalDependencies || {};

    // 检查必需依赖
    for (const [depName, depVersion] of Object.entries(dependencies)) {
      // 如果依赖是另一个模块
      if (depName.startsWith('rebot-plugin-') || depName.startsWith('rebot-adapter-')) {
        const depType = depName.startsWith('rebot-plugin-') ? ModuleType.PLUGIN : ModuleType.ADAPTER;
        const depId = `${depType}:${depName.replace(/^rebot-(plugin|adapter)-/, '')}`;

        const depInfo = this.modules.get(depId);
        if (!depInfo) {
          throw new Error(`依赖模块不存在: ${depName} (${depVersion})`);
        }

        if (depInfo.status === ModuleStatus.DISABLED) {
          throw new Error(`依赖模块已禁用: ${depName} (${depVersion})`);
        }

        // 如果依赖模块未加载，先加载它
        if (depInfo.status === ModuleStatus.UNLOADED) {
          await this.loadModule(depId);
        }
      }
    }

    // 检查可选依赖
    for (const [depName, depVersion] of Object.entries(optionalDependencies)) {
      // 如果依赖是另一个模块
      if (depName.startsWith('rebot-plugin-') || depName.startsWith('rebot-adapter-')) {
        const depType = depName.startsWith('rebot-plugin-') ? ModuleType.PLUGIN : ModuleType.ADAPTER;
        const depId = `${depType}:${depName.replace(/^rebot-(plugin|adapter)-/, '')}`;

        const depInfo = this.modules.get(depId);
        if (depInfo && depInfo.status === ModuleStatus.UNLOADED) {
          try {
            await this.loadModule(depId);
          } catch (error) {
            this.logger.warn(`加载可选依赖模块 ${depName} 失败:`, error);
          }
        }
      }
    }
  }

  /**
   * 设置热重载
   */
  private setupHotReload(): void {
    const directories = [
      this.config.pluginsDir,
      this.config.adaptersDir,
      this.config.extensionsDir
    ];

    for (const directory of directories) {
      if (fs.existsSync(directory)) {
        const watcher = fs.watch(directory, { recursive: true }, (eventType, filename) => {
          if (filename && (filename.endsWith('.js') || filename.endsWith('.ts'))) {
            this.handleFileChange(directory, filename);
          }
        });

        this.watchers.set(directory, watcher);
        this.logger.debug(`设置热重载监听: ${directory}`);
      }
    }
  }

  /**
   * 处理文件变化
   */
  private async handleFileChange(directory: string, filename: string): Promise<void> {
    try {
      // 找到对应的模块
      const modulePath = path.dirname(path.join(directory, filename));
      const moduleInfo = Array.from(this.modules.values()).find(
        module => module.path === modulePath
      );

      if (moduleInfo && moduleInfo.status === ModuleStatus.LOADED) {
        this.logger.info(`检测到文件变化，重新加载模块: ${moduleInfo.id}`);
        await this.reloadModule(moduleInfo.id);
      }
    } catch (error) {
      this.logger.error(`处理文件变化失败 (${filename}):`, error);
    }
  }

  /**
   * 获取所有模块信息
   */
  public getAllModules(): ModuleInfo[] {
    return Array.from(this.modules.values());
  }

  /**
   * 获取特定类型的模块信息
   */
  public getModulesByType(type: ModuleType): ModuleInfo[] {
    return this.getAllModules().filter(module => module.type === type);
  }

  /**
   * 获取特定状态的模块信息
   */
  public getModulesByStatus(status: ModuleStatus): ModuleInfo[] {
    return this.getAllModules().filter(module => module.status === status);
  }

  /**
   * 获取特定模块信息
   */
  public getModule(id: string): ModuleInfo | undefined {
    return this.modules.get(id);
  }

  /**
   * 获取已加载的模块
   */
  public getLoadedModule(id: string): any {
    return this.loadedModules.get(id);
  }

  /**
   * 获取所有已加载的模块
   */
  public getAllLoadedModules(): Map<string, any> {
    return new Map(this.loadedModules);
  }

  /**
   * 检查模块是否已加载
   */
  public isModuleLoaded(id: string): boolean {
    return this.loadedModules.has(id);
  }

  /**
   * 启用模块
   */
  public enableModule(id: string): boolean {
    const moduleInfo = this.modules.get(id);
    if (!moduleInfo) {
      return false;
    }

    if (moduleInfo.status === ModuleStatus.DISABLED) {
      moduleInfo.status = ModuleStatus.UNLOADED;

      // 更新配置
      if (this.config.disabledModules) {
        const index = this.config.disabledModules.indexOf(id);
        if (index !== -1) {
          this.config.disabledModules.splice(index, 1);
        }
      }

      if (this.config.enabledModules && !this.config.enabledModules.includes(id)) {
        this.config.enabledModules.push(id);
      }

      this.logger.info(`模块已启用: ${id}`);
      return true;
    }

    return false;
  }

  /**
   * 禁用模块
   */
  public disableModule(id: string): boolean {
    const moduleInfo = this.modules.get(id);
    if (!moduleInfo) {
      return false;
    }

    // 如果模块已加载，先卸载它
    if (moduleInfo.status === ModuleStatus.LOADED) {
      this.unloadModule(id).catch(error => {
        this.logger.error(`卸载模块 ${id} 失败:`, error);
      });
    }

    moduleInfo.status = ModuleStatus.DISABLED;

    // 更新配置
    if (this.config.enabledModules) {
      const index = this.config.enabledModules.indexOf(id);
      if (index !== -1) {
        this.config.enabledModules.splice(index, 1);
      }
    }

    if (this.config.disabledModules && !this.config.disabledModules.includes(id)) {
      this.config.disabledModules.push(id);
    }

    this.logger.info(`模块已禁用: ${id}`);
    return true;
  }

  /**
   * 获取模块依赖信息
   */
  public getModuleDependencies(id: string): ModuleDependency[] {
    const moduleInfo = this.modules.get(id);
    if (!moduleInfo) {
      return [];
    }

    const dependencies: ModuleDependency[] = [];

    // 处理必需依赖
    for (const [name, version] of Object.entries(moduleInfo.dependencies)) {
      dependencies.push({
        name,
        version,
        required: true,
        loaded: this.isModuleLoaded(name)
      });
    }

    // 处理可选依赖
    for (const [name, version] of Object.entries(moduleInfo.optionalDependencies)) {
      dependencies.push({
        name,
        version,
        required: false,
        loaded: this.isModuleLoaded(name)
      });
    }

    return dependencies;
  }

  /**
   * 销毁模块加载器
   */
  public async destroy(): Promise<void> {
    // 卸载所有模块
    for (const id of this.loadedModules.keys()) {
      try {
        await this.unloadModule(id);
      } catch (error) {
        this.logger.error(`卸载模块 ${id} 失败:`, error);
      }
    }

    // 关闭文件监听器
    for (const watcher of this.watchers.values()) {
      watcher.close();
    }
    this.watchers.clear();

    this.logger.info('模块加载器已销毁');
  }
}