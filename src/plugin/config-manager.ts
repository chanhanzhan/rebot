/**
 * 插件配置管理器
 * 负责从插件目录加载和管理插件配置
 */

import { EventEmitter } from 'events';
import * as yaml from 'js-yaml';
import * as fs from 'fs';
import * as path from 'path';
import { FileUtils } from '../util/common';
import { Logger } from '../core/type';

/**
 * 插件配置选项
 */
export interface PluginConfigOptions {
  pluginPath: string;           // 插件目录路径
  configFileName?: string;      // 配置文件名，默认为 config.yaml
  logger?: Logger;              // 日志记录器
  enableWatch?: boolean;        // 是否启用配置热重载
}

/**
 * 插件配置管理器
 * 从插件自己的目录中加载配置
 */
export class PluginConfigManager extends EventEmitter {
  private config: Record<string, any> = {};
  private pluginPath: string;
  private configFileName: string;
  private configFilePath: string;
  private logger?: Logger;
  private enableWatch: boolean;
  private watcher?: fs.FSWatcher;

  constructor(options: PluginConfigOptions) {
    super();
    this.pluginPath = options.pluginPath;
    this.configFileName = options.configFileName || 'config.yaml';
    this.configFilePath = path.join(this.pluginPath, this.configFileName);
    this.logger = options.logger;
    this.enableWatch = options.enableWatch ?? false;
  }

  /**
   * 加载插件配置
   */
  async load(): Promise<void> {
    try {
      // 加载插件目录内的配置文件
      const config = await this.loadConfigFile(this.configFilePath);

      if (config) {
        this.config = config;
        this.logger?.debug('插件配置加载成功', { 
          path: this.configFilePath,
          keys: Object.keys(config)
        });
      } else {
        // 如果没有配置文件，使用空配置
        this.config = {};
        this.logger?.debug('插件未提供配置文件，使用空配置', { 
          path: this.configFilePath 
        });
      }

      // 启用热重载
      if (this.enableWatch && config) {
        this.watchConfigFile();
      }

      this.emit('loaded', { config: this.config });

    } catch (error) {
      this.logger?.error('加载插件配置失败', error as Error, {
        path: this.configFilePath
      });
      this.emit('error', error);
      throw error;
    }
  }

  /**
   * 加载配置文件
   */
  private async loadConfigFile(filePath: string): Promise<Record<string, any> | null> {
    try {
      if (!await FileUtils.exists(filePath)) {
        return null;
      }

      const content = fs.readFileSync(filePath, 'utf8');
      const data = yaml.load(content) as Record<string, any>;

      return data;

    } catch (error) {
      this.logger?.warn('读取配置文件失败', { 
        file: filePath, 
        error: (error as Error).message 
      });
      return null;
    }
  }

  /**
   * 监听配置文件变化
   */
  private watchConfigFile(): void {
    if (!fs.existsSync(this.configFilePath)) {
      return;
    }

    try {
      this.watcher = fs.watch(this.configFilePath, async (eventType) => {
        if (eventType === 'change') {
          this.logger?.info('检测到配置文件变化，重新加载', { 
            path: this.configFilePath 
          });
          await this.reload();
        }
      });
    } catch (error) {
      this.logger?.warn('无法监听配置文件', { 
        path: this.configFilePath,
        error: (error as Error).message
      });
    }
  }

  /**
   * 重新加载配置
   */
  async reload(): Promise<void> {
    try {
      await this.load();
      this.emit('reloaded', { config: this.config });
      this.logger?.info('插件配置已重新加载', { 
        path: this.configFilePath 
      });
    } catch (error) {
      this.logger?.error('重新加载配置失败', error as Error);
      this.emit('reload:error', { error });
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
    const keys = path.split('.');
    const lastKey = keys.pop()!;
    let current = this.config;

    for (const key of keys) {
      if (!current[key] || typeof current[key] !== 'object') {
        current[key] = {};
      }
      current = current[key];
    }

    current[lastKey] = value;
    this.emit('updated', { path, value });
  }

  /**
   * 获取所有配置
   */
  getAll(): Record<string, any> {
    return { ...this.config };
  }

  /**
   * 保存配置到文件
   */
  async save(): Promise<void> {
    try {
      // 确保目录存在
      await FileUtils.ensureDir(path.dirname(this.configFilePath));

      // 转换为YAML并保存
      const yamlContent = yaml.dump(this.config, {
        indent: 2,
        lineWidth: -1,
        noRefs: true
      });

      fs.writeFileSync(this.configFilePath, yamlContent, 'utf8');
      this.emit('saved', { path: this.configFilePath });
      this.logger?.info('配置已保存', { path: this.configFilePath });

    } catch (error) {
      this.logger?.error('保存配置失败', error as Error);
      this.emit('save:error', { error });
      throw error;
    }
  }

  /**
   * 停止监听
   */
  stopWatching(): void {
    if (this.watcher) {
      this.watcher.close();
      this.watcher = undefined;
    }
  }

  /**
   * 销毁配置管理器
   */
  destroy(): void {
    this.stopWatching();
    this.removeAllListeners();
    this.config = {};
  }
}

/**
 * 创建插件配置管理器
 */
export function createPluginConfigManager(options: PluginConfigOptions): PluginConfigManager {
  return new PluginConfigManager(options);
}

export default {
  PluginConfigManager,
  createPluginConfigManager
};
