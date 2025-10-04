import { EventEmitter } from 'events';
import * as yaml from 'js-yaml';
import * as fs from 'fs';
import * as path from 'path';

// 配置项类型定义
export interface ConfigSchema {
  // 适配器配置
  adapters: {
    [key: string]: {
      enabled: boolean;
      [key: string]: any;
    };
  };

  // 数据库配置
  database: {
    type: 'sqlite' | 'redis';
    sqlite?: {
      path: string;
    };
    redis?: {
      host: string;
      port: number;
      password?: string;
    };
  };

  // 日志配置
  logger: {
    level: string;
    format: 'json' | 'simple';
  };

  // 插件配置
  plugins: {
    [key: string]: {
      enabled: boolean;
      [key: string]: any;
    };
  };

  // 其他通用配置
  [key: string]: any;
}

// 默认配置
const defaultConfig: ConfigSchema = {
  adapters: {},
  database: {
    type: 'sqlite',
    sqlite: {
      path: './data/database.db'
    }
  },
  logger: {
    level: 'info',
    format: 'simple'
  },
  adapters: [],
  plugins: []
};

/**
 * 配置管理器
 * 负责加载、验证、热重载配置
 */
export class ConfigManager extends EventEmitter {
  private config: ConfigSchema = { ...defaultConfig };
  private configPath: string = './config/config.yaml';
  private watchers: Map<string, fs.FSWatcher> = new Map();

  constructor(configPath?: string) {
    super();
    if (configPath) {
      this.configPath = configPath;
    }
  }

  /**
   * 加载配置
   */
  async load(): Promise<void> {
    try {
      // 检查配置文件是否存在
      if (fs.existsSync(this.configPath)) {
        const configFile = fs.readFileSync(this.configPath, 'utf8');
        const loadedConfig = yaml.load(configFile) as Partial<ConfigSchema>;

        // 合并默认配置和加载的配置
        this.config = this.mergeConfig(defaultConfig, loadedConfig);
      } else {
        // 如果配置文件不存在，使用默认配置
        this.config = { ...defaultConfig };
        // 创建默认配置文件
        this.createDefaultConfig();
      }

      console.log('配置加载成功');
    } catch (error) {
      console.error('配置加载失败:', error);
      throw error;
    }
  }

  /**
   * 合并配置
   */
  private mergeConfig(defaultConfig: ConfigSchema, loadedConfig: Partial<ConfigSchema>): ConfigSchema {
    const merged = { ...defaultConfig };

    // 合并适配器配置
    if (loadedConfig.adapters) {
      merged.adapters = { ...merged.adapters, ...loadedConfig.adapters };
    }

    // 合并数据库配置
    if (loadedConfig.database) {
      merged.database = { ...merged.database, ...loadedConfig.database };
    }

    // 合并日志配置
    if (loadedConfig.logger) {
      merged.logger = { ...merged.logger, ...loadedConfig.logger };
    }

    // 合并插件配置
    if (loadedConfig.plugins) {
      merged.plugins = { ...merged.plugins, ...loadedConfig.plugins };
    }

    // 合并其他配置
    Object.keys(loadedConfig).forEach(key => {
      if (!['adapters', 'database', 'logger', 'plugins'].includes(key)) {
        (merged as any)[key] = (loadedConfig as any)[key];
      }
    });

    return merged;
  }

  /**
   * 创建默认配置文件
   */
  private createDefaultConfig(): void {
    try {
      const configDir = path.dirname(this.configPath);
      if (!fs.existsSync(configDir)) {
        fs.mkdirSync(configDir, { recursive: true });
      }

      const yamlStr = yaml.dump(defaultConfig);
      fs.writeFileSync(this.configPath, yamlStr, 'utf8');
      console.log(`默认配置文件已创建: ${this.configPath}`);
    } catch (error) {
      console.error('创建默认配置文件失败:', error);
    }
  }

  /**
   * 获取配置项
   */
  get<T>(key: string): T {
    return this.getByPath(this.config, key) as T;
  }

  /**
   * 根据路径获取配置值
   */
  private getByPath(obj: any, path: string): any {
    return path.split('.').reduce((prev, curr) => prev?.[curr], obj);
  }

  /**
   * 设置配置项
   */
  set(key: string, value: any): void {
    const keys = key.split('.');
    const lastKey = keys.pop()!;
    const target = keys.reduce((obj, k) => obj[k] = obj[k] || {}, this.config);
    const oldValue = target[lastKey];
    target[lastKey] = value;

    // 触发配置变更事件
    this.emit('configChange', { key, oldValue, newValue: value });
  }

  /**
   * 获取全部配置
   */
  getAll(): ConfigSchema {
    return { ...this.config };
  }

  /**
   * 启用配置热重载
   */
  enableHotReload(): void {
    try {
      // 监听配置文件变更
      const watcher = fs.watch(this.configPath, async (eventType) => {
        if (eventType === 'change') {
          console.log('检测到配置文件变更，重新加载...');
          await this.load();
          this.emit('hotReload', this.config);
        }
      });

      this.watchers.set(this.configPath, watcher);
      console.log('配置热重载已启用');
    } catch (error) {
      console.error('启用配置热重载失败:', error);
    }
  }

  /**
   * 禁用配置热重载
   */
  disableHotReload(): void {
    const watcher = this.watchers.get(this.configPath);
    if (watcher) {
      watcher.close();
      this.watchers.delete(this.configPath);
      console.log('配置热重载已禁用');
    }
  }

  /**
   * 验证配置
   */
  validate(): boolean {
    // 检查必需的配置项
    if (!this.config.database) {
      console.error('缺少数据库配置');
      return false;
    }

    if (!this.config.logger) {
      console.error('缺少日志配置');
      return false;
    }

    return true;
  }
}

// 导出单例配置管理器
export const configManager = new ConfigManager();