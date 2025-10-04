/**
 * 增强配置管理器
 * 支持多文件加载、环境变量、配置验证和热重载
 */

import { EventEmitter } from 'events';
import * as yaml from 'js-yaml';
import * as fs from 'fs';
import * as path from 'path';
import { FileUtils } from '../util/common';

/**
 * 配置加载选项
 */
export interface ConfigLoadOptions {
  configDir?: string;
  defaultConfigDir?: string;
  enableWatch?: boolean;
  enableEnvOverride?: boolean;
  validateOnLoad?: boolean;
}

/**
 * 配置文件信息
 */
export interface ConfigFileInfo {
  name: string;
  path: string;
  loaded: boolean;
  lastModified?: number;
  error?: Error;
}

/**
 * 增强配置管理器
 */
export class EnhancedConfigManager extends EventEmitter {
  private config: Record<string, any> = {};
  private configFiles = new Map<string, ConfigFileInfo>();
  private watchers = new Map<string, fs.FSWatcher>();
  private options: Required<ConfigLoadOptions>;

  constructor(options: ConfigLoadOptions = {}) {
    super();
    this.options = {
      configDir: options.configDir || './config/config',
      defaultConfigDir: options.defaultConfigDir || './config/default_config',
      enableWatch: options.enableWatch ?? false,
      enableEnvOverride: options.enableEnvOverride ?? true,
      validateOnLoad: options.validateOnLoad ?? true
    };
  }

  /**
   * 加载所有配置文件
   */
  async loadAll(): Promise<void> {
    try {
      // 1. 加载默认配置
      await this.loadConfigDirectory(this.options.defaultConfigDir, 'default');

      // 2. 加载实际配置（覆盖默认配置）
      await this.loadConfigDirectory(this.options.configDir, 'config');

      // 3. 应用环境变量覆盖
      if (this.options.enableEnvOverride) {
        this.applyEnvOverrides();
      }

      // 4. 验证配置
      if (this.options.validateOnLoad) {
        this.validateConfig();
      }

      // 5. 启用热重载
      if (this.options.enableWatch) {
        this.watchConfigFiles();
      }

      this.emit('loaded', { config: this.config });
    } catch (error) {
      this.emit('error', error);
      throw error;
    }
  }

  /**
   * 加载配置目录中的所有YAML文件
   */
  private async loadConfigDirectory(dirPath: string, type: 'default' | 'config'): Promise<void> {
    if (!await FileUtils.exists(dirPath)) {
      return;
    }

    const files = fs.readdirSync(dirPath);
    const yamlFiles = files.filter(f => f.endsWith('.yaml') || f.endsWith('.yml'));

    for (const file of yamlFiles) {
      const filePath = path.join(dirPath, file);
      const fileName = path.basename(file, path.extname(file));

      try {
        const content = fs.readFileSync(filePath, 'utf8');
        const data = yaml.load(content) as Record<string, any>;

        // 合并配置
        if (type === 'default') {
          this.config = this.deepMerge(this.config, data);
        } else {
          // 实际配置覆盖默认配置
          this.config = this.deepMerge(this.config, data);
        }

        // 记录文件信息
        this.configFiles.set(filePath, {
          name: fileName,
          path: filePath,
          loaded: true,
          lastModified: fs.statSync(filePath).mtimeMs
        });

      } catch (error) {
        this.configFiles.set(filePath, {
          name: fileName,
          path: filePath,
          loaded: false,
          error: error as Error
        });
        this.emit('file:error', { file: filePath, error });
      }
    }
  }

  /**
   * 深度合并对象
   */
  private deepMerge(target: any, source: any): any {
    const result = { ...target };

    for (const key in source) {
      if (source.hasOwnProperty(key)) {
        if (this.isObject(source[key]) && this.isObject(target[key])) {
          result[key] = this.deepMerge(target[key], source[key]);
        } else {
          result[key] = source[key];
        }
      }
    }

    return result;
  }

  /**
   * 判断是否为对象
   */
  private isObject(item: any): boolean {
    return item && typeof item === 'object' && !Array.isArray(item);
  }

  /**
   * 应用环境变量覆盖
   * 格式: BOT_DATABASE_TYPE=redis
   */
  private applyEnvOverrides(): void {
    const prefix = 'BOT_';
    const envVars = Object.keys(process.env).filter(key => key.startsWith(prefix));

    for (const envVar of envVars) {
      const value = process.env[envVar];
      if (value === undefined) continue;

      // 移除前缀并转换为配置路径
      const configPath = envVar
        .substring(prefix.length)
        .toLowerCase()
        .split('_')
        .join('.');

      // 设置配置值
      this.setByPath(this.config, configPath, this.parseValue(value));
    }
  }

  /**
   * 解析环境变量值
   */
  private parseValue(value: string): any {
    // 尝试解析为 JSON
    try {
      return JSON.parse(value);
    } catch {
      // 解析为布尔值
      if (value.toLowerCase() === 'true') return true;
      if (value.toLowerCase() === 'false') return false;

      // 解析为数字
      if (!isNaN(Number(value))) return Number(value);

      // 返回字符串
      return value;
    }
  }

  /**
   * 通过路径设置值
   */
  private setByPath(obj: any, path: string, value: any): void {
    const keys = path.split('.');
    const lastKey = keys.pop()!;
    let current = obj;

    for (const key of keys) {
      if (!current[key] || typeof current[key] !== 'object') {
        current[key] = {};
      }
      current = current[key];
    }

    current[lastKey] = value;
  }

  /**
   * 验证配置
   */
  private validateConfig(): void {
    const errors: string[] = [];

    // 验证必需字段
    if (!this.config.database || !this.config.database.type) {
      errors.push('database.type is required');
    }

    if (!this.config.adapters) {
      errors.push('adapters configuration is required');
    }

    if (!this.config.plugins) {
      errors.push('plugins configuration is required');
    }

    if (errors.length > 0) {
      const error = new Error(`Configuration validation failed:\n${errors.join('\n')}`);
      this.emit('validation:error', { errors });
      throw error;
    }

    this.emit('validation:success');
  }

  /**
   * 监听配置文件变化
   */
  private watchConfigFiles(): void {
    for (const [filePath, info] of this.configFiles) {
      if (!info.loaded) continue;

      const watcher = fs.watch(filePath, async (eventType) => {
        if (eventType === 'change') {
          await this.reloadFile(filePath);
        }
      });

      this.watchers.set(filePath, watcher);
    }
  }

  /**
   * 重新加载单个配置文件
   */
  private async reloadFile(filePath: string): Promise<void> {
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const data = yaml.load(content) as Record<string, any>;

      // 重新加载所有配置
      await this.loadAll();

      this.emit('file:reloaded', { file: filePath });
      this.emit('reloaded', { config: this.config });
    } catch (error) {
      this.emit('file:reload:error', { file: filePath, error });
    }
  }

  /**
   * 获取配置值
   */
  get<T = any>(path: string, defaultValue?: T): T {
    const keys = path.split('.');
    let value: any = this.config;

    for (const key of keys) {
      if (value === null || value === undefined) {
        return defaultValue as T;
      }
      value = value[key];
    }

    return (value !== undefined ? value : defaultValue) as T;
  }

  /**
   * 设置配置值
   */
  set(path: string, value: any): void {
    this.setByPath(this.config, path, value);
    this.emit('updated', { path, value });
  }

  /**
   * 获取所有配置
   */
  getAll(): Record<string, any> {
    return { ...this.config };
  }

  /**
   * 获取适配器配置
   */
  getAdapterConfig(adapterId: string): any {
    return this.get(`adapters.${adapterId}`);
  }

  /**
   * 获取所有启用的适配器
   */
  getEnabledAdapters(): Array<{ id: string; config: any }> {
    const adapters = this.get('adapters', {});
    return Object.entries(adapters)
      .filter(([_, config]: [string, any]) => config.enabled)
      .map(([id, config]) => ({ id, config }));
  }

  /**
   * 获取插件配置
   */
  getPluginConfig(): any {
    return this.get('plugins', {});
  }

  /**
   * 获取数据库配置
   */
  getDatabaseConfig(): any {
    return this.get('database');
  }

  /**
   * 获取日志配置
   */
  getLoggingConfig(): any {
    return this.get('logging', {
      level: 'info',
      file: true,
      console: true,
      enableColors: true
    });
  }

  /**
   * 获取配置文件列表
   */
  getConfigFiles(): ConfigFileInfo[] {
    return Array.from(this.configFiles.values());
  }

  /**
   * 停止监听
   */
  stopWatching(): void {
    for (const watcher of this.watchers.values()) {
      watcher.close();
    }
    this.watchers.clear();
  }

  /**
   * 销毁配置管理器
   */
  destroy(): void {
    this.stopWatching();
    this.removeAllListeners();
    this.config = {};
    this.configFiles.clear();
  }
}

/**
 * 全局配置管理器实例
 */
let globalConfigManager: EnhancedConfigManager | null = null;

/**
 * 获取全局配置管理器
 */
export function getGlobalConfigManager(): EnhancedConfigManager {
  if (!globalConfigManager) {
    globalConfigManager = new EnhancedConfigManager();
  }
  return globalConfigManager;
}

/**
 * 设置全局配置管理器
 */
export function setGlobalConfigManager(manager: EnhancedConfigManager): void {
  globalConfigManager = manager;
}

/**
 * 创建配置管理器
 */
export function createConfigManager(options?: ConfigLoadOptions): EnhancedConfigManager {
  return new EnhancedConfigManager(options);
}

/**
 * 默认导出
 */
export default {
  EnhancedConfigManager,
  getGlobalConfigManager,
  setGlobalConfigManager,
  createConfigManager
};


