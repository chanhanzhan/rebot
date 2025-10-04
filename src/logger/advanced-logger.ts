/**
 * 高级日志系统
 * 提供结构化日志、日志轮转、性能日志、审计日志等高级功能
 */

import { Logger, LogLevel, LogEntry } from '../core/type';
import * as fs from 'fs/promises';
import * as path from 'path';

/**
 * 日志配置
 */
export interface AdvancedLoggerConfig {
  level: LogLevel;
  console: boolean;
  file: boolean;
  filePath?: string;
  rotation: {
    enabled: boolean;
    maxSize: number;        // 最大文件大小(字节)
    maxFiles: number;       // 保留的最大文件数
    compressOld: boolean;   // 压缩旧日志文件
  };
  structured: boolean;      // 是否使用结构化日志
  performance: boolean;     // 是否启用性能日志
  audit: boolean;           // 是否启用审计日志
  auditPath?: string;       // 审计日志路径
  colorize: boolean;        // 终端颜色
  timestamp: boolean;       // 是否显示时间戳
  context: boolean;         // 是否显示上下文
}

/**
 * 性能日志条目
 */
export interface PerformanceLogEntry {
  operation: string;
  startTime: number;
  endTime: number;
  duration: number;
  metadata?: Record<string, any>;
}

/**
 * 审计日志条目
 */
export interface AuditLogEntry {
  timestamp: number;
  userId?: string;
  action: string;
  resource: string;
  result: 'success' | 'failure';
  details?: Record<string, any>;
}

/**
 * 日志格式化器
 */
class LogFormatter {
  /**
   * 格式化为JSON
   */
  static toJSON(entry: LogEntry): string {
    return JSON.stringify({
      timestamp: new Date(entry.timestamp).toISOString(),
      level: LogLevel[entry.level],
      message: entry.message,
      context: entry.context,
      metadata: entry.metadata,
      error: entry.error ? {
        message: entry.error.message,
        stack: entry.error.stack
      } : undefined
    });
  }

  /**
   * 格式化为文本
   */
  static toText(entry: LogEntry, colorize: boolean = false): string {
    const timestamp = new Date(entry.timestamp).toISOString();
    const level = this.formatLevel(entry.level, colorize);
    const context = entry.context ? `[${entry.context}]` : '';
    const message = entry.message;
    const metadata = entry.metadata ? ` ${JSON.stringify(entry.metadata)}` : '';
    const error = entry.error ? `\n${entry.error.stack}` : '';

    return `${timestamp} ${level} ${context} ${message}${metadata}${error}`;
  }

  /**
   * 格式化日志级别
   */
  private static formatLevel(level: LogLevel, colorize: boolean): string {
    const levelStr = LogLevel[level].padEnd(5);
    
    if (!colorize) {
      return levelStr;
    }

    const colors = {
      [LogLevel.DEBUG]: '\x1b[36m',   // 青色
      [LogLevel.INFO]: '\x1b[32m',    // 绿色
      [LogLevel.WARN]: '\x1b[33m',    // 黄色
      [LogLevel.ERROR]: '\x1b[31m',   // 红色
      [LogLevel.FATAL]: '\x1b[35m'    // 紫色
    };

    const reset = '\x1b[0m';
    return `${colors[level]}${levelStr}${reset}`;
  }
}

/**
 * 日志轮转管理器
 */
class LogRotationManager {
  private config: AdvancedLoggerConfig['rotation'];
  private filePath: string;

  constructor(filePath: string, config: AdvancedLoggerConfig['rotation']) {
    this.filePath = filePath;
    this.config = config;
  }

  /**
   * 检查是否需要轮转
   */
  async shouldRotate(): Promise<boolean> {
    if (!this.config.enabled) {
      return false;
    }

    try {
      const stats = await fs.stat(this.filePath);
      return stats.size >= this.config.maxSize;
    } catch (error) {
      // 文件不存在
      return false;
    }
  }

  /**
   * 执行轮转
   */
  async rotate(): Promise<void> {
    const dir = path.dirname(this.filePath);
    const ext = path.extname(this.filePath);
    const base = path.basename(this.filePath, ext);
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const rotatedPath = path.join(dir, `${base}.${timestamp}${ext}`);

    // 重命名当前日志文件
    await fs.rename(this.filePath, rotatedPath);

    // 压缩旧文件（如果启用）
    if (this.config.compressOld) {
      await this.compressFile(rotatedPath);
    }

    // 清理旧文件
    await this.cleanupOldFiles(dir, base, ext);
  }

  /**
   * 压缩文件
   */
  private async compressFile(filePath: string): Promise<void> {
    // 这里可以使用zlib或其他压缩库
    // 简化实现，实际项目中应该使用真正的压缩
    const compressed = filePath + '.gz';
    const content = await fs.readFile(filePath, 'utf8');
    await fs.writeFile(compressed, content); // 简化版
    await fs.unlink(filePath);
  }

  /**
   * 清理旧文件
   */
  private async cleanupOldFiles(dir: string, base: string, ext: string): Promise<void> {
    const files = await fs.readdir(dir);
    const pattern = new RegExp(`^${base}\\..*${ext}(\\.gz)?$`);
    
    const logFiles = files
      .filter(f => pattern.test(f))
      .map(f => path.join(dir, f));

    // 按修改时间排序
    const fileStats = await Promise.all(
      logFiles.map(async f => ({
        path: f,
        mtime: (await fs.stat(f)).mtime
      }))
    );

    fileStats.sort((a, b) => b.mtime.getTime() - a.mtime.getTime());

    // 删除超出限制的文件
    for (let i = this.config.maxFiles; i < fileStats.length; i++) {
      await fs.unlink(fileStats[i].path);
    }
  }
}

/**
 * 高级日志记录器实现
 */
export class AdvancedLogger implements Logger {
  private config: AdvancedLoggerConfig;
  private rotationManager?: LogRotationManager;
  private fileHandle?: fs.FileHandle;
  private performanceLogs: PerformanceLogEntry[] = [];
  private auditLogs: AuditLogEntry[] = [];
  private contextStack: string[] = [];

  constructor(config: Partial<AdvancedLoggerConfig> = {}) {
    this.config = {
      level: LogLevel.INFO,
      console: true,
      file: false,
      rotation: {
        enabled: false,
        maxSize: 10 * 1024 * 1024, // 10MB
        maxFiles: 5,
        compressOld: false
      },
      structured: false,
      performance: false,
      audit: false,
      colorize: true,
      timestamp: true,
      context: true,
      ...config
    };

    if (this.config.file && this.config.filePath) {
      this.rotationManager = new LogRotationManager(
        this.config.filePath,
        this.config.rotation
      );
    }
  }

  /**
   * 初始化日志器
   */
  async initialize(): Promise<void> {
    if (this.config.file && this.config.filePath) {
      const dir = path.dirname(this.config.filePath);
      await fs.mkdir(dir, { recursive: true });
      this.fileHandle = await fs.open(this.config.filePath, 'a');
    }

    if (this.config.audit && this.config.auditPath) {
      const dir = path.dirname(this.config.auditPath);
      await fs.mkdir(dir, { recursive: true });
    }
  }

  // ==================== 日志方法 ====================

  debug(message: string, metadata?: Record<string, any>): void {
    this.log(LogLevel.DEBUG, message, undefined, metadata);
  }

  info(message: string, metadata?: Record<string, any>): void {
    this.log(LogLevel.INFO, message, undefined, metadata);
  }

  warn(message: string, metadata?: Record<string, any>): void {
    this.log(LogLevel.WARN, message, undefined, metadata);
  }

  error(message: string, error?: Error, metadata?: Record<string, any>): void {
    this.log(LogLevel.ERROR, message, error, metadata);
  }

  fatal(message: string, error?: Error, metadata?: Record<string, any>): void {
    this.log(LogLevel.FATAL, message, error, metadata);
  }

  /**
   * 核心日志方法
   */
  private async log(
    level: LogLevel,
    message: string,
    error?: Error,
    metadata?: Record<string, any>
  ): Promise<void> {
    if (level < this.config.level) {
      return;
    }

    const entry: LogEntry = {
      timestamp: Date.now(),
      level,
      message,
      context: this.contextStack.join(':'),
      metadata,
      error
    };

    // 输出到控制台
    if (this.config.console) {
      const formatted = this.config.structured
        ? LogFormatter.toJSON(entry)
        : LogFormatter.toText(entry, this.config.colorize);
      console.log(formatted);
    }

    // 写入文件
    if (this.config.file && this.fileHandle) {
      await this.writeToFile(entry);
    }
  }

  /**
   * 写入文件
   */
  private async writeToFile(entry: LogEntry): Promise<void> {
    if (!this.fileHandle) {
      return;
    }

    // 检查是否需要轮转
    if (this.rotationManager && await this.rotationManager.shouldRotate()) {
      await this.fileHandle.close();
      await this.rotationManager.rotate();
      this.fileHandle = await fs.open(this.config.filePath!, 'a');
    }

    const line = this.config.structured
      ? LogFormatter.toJSON(entry)
      : LogFormatter.toText(entry, false);

    await this.fileHandle.write(line + '\n');
  }

  // ==================== 性能日志 ====================

  /**
   * 开始性能追踪
   */
  startPerformance(operation: string, metadata?: Record<string, any>): string {
    if (!this.config.performance) {
      return '';
    }

    const id = `${operation}_${Date.now()}_${Math.random().toString(36).substring(7)}`;
    const entry: PerformanceLogEntry = {
      operation,
      startTime: Date.now(),
      endTime: 0,
      duration: 0,
      metadata
    };

    this.performanceLogs.push(entry);
    return id;
  }

  /**
   * 结束性能追踪
   */
  endPerformance(id: string): void {
    if (!this.config.performance) {
      return;
    }

    const entry = this.performanceLogs.find(e => 
      `${e.operation}_${e.startTime}` === id.substring(0, id.lastIndexOf('_'))
    );

    if (entry) {
      entry.endTime = Date.now();
      entry.duration = entry.endTime - entry.startTime;

      this.info('Performance', {
        operation: entry.operation,
        duration: entry.duration,
        ...entry.metadata
      });
    }
  }

  /**
   * 测量异步操作性能
   */
  async measureAsync<T>(
    operation: string,
    fn: () => Promise<T>,
    metadata?: Record<string, any>
  ): Promise<T> {
    const id = this.startPerformance(operation, metadata);
    try {
      const result = await fn();
      this.endPerformance(id);
      return result;
    } catch (error) {
      this.endPerformance(id);
      throw error;
    }
  }

  /**
   * 测量同步操作性能
   */
  measure<T>(
    operation: string,
    fn: () => T,
    metadata?: Record<string, any>
  ): T {
    const id = this.startPerformance(operation, metadata);
    try {
      const result = fn();
      this.endPerformance(id);
      return result;
    } catch (error) {
      this.endPerformance(id);
      throw error;
    }
  }

  // ==================== 审计日志 ====================

  /**
   * 记录审计日志
   */
  async audit(
    action: string,
    resource: string,
    result: 'success' | 'failure',
    userId?: string,
    details?: Record<string, any>
  ): Promise<void> {
    if (!this.config.audit) {
      return;
    }

    const entry: AuditLogEntry = {
      timestamp: Date.now(),
      userId,
      action,
      resource,
      result,
      details
    };

    this.auditLogs.push(entry);

    // 写入审计日志文件
    if (this.config.auditPath) {
      const line = JSON.stringify(entry) + '\n';
      await fs.appendFile(this.config.auditPath, line);
    }

    // 也记录到常规日志
    this.info('Audit', {
      action,
      resource,
      result,
      userId,
      ...details
    });
  }

  // ==================== 上下文管理 ====================

  /**
   * 创建子日志器（带上下文）
   */
  child(context: string): Logger {
    const child = new AdvancedLogger(this.config);
    child.contextStack = [...this.contextStack, context];
    child.fileHandle = this.fileHandle;
    child.rotationManager = this.rotationManager;
    return child;
  }

  /**
   * 推送上下文
   */
  pushContext(context: string): void {
    this.contextStack.push(context);
  }

  /**
   * 弹出上下文
   */
  popContext(): void {
    this.contextStack.pop();
  }

  /**
   * 在特定上下文中执行
   */
  async withContext<T>(context: string, fn: () => Promise<T>): Promise<T> {
    this.pushContext(context);
    try {
      return await fn();
    } finally {
      this.popContext();
    }
  }

  // ==================== 配置管理 ====================

  setLevel(level: LogLevel): void {
    this.config.level = level;
  }

  getLevel(): LogLevel {
    return this.config.level;
  }

  /**
   * 更新配置
   */
  updateConfig(config: Partial<AdvancedLoggerConfig>): void {
    this.config = {
      ...this.config,
      ...config
    };
  }

  // ==================== 查询和统计 ====================

  /**
   * 获取性能日志
   */
  getPerformanceLogs(limit?: number): PerformanceLogEntry[] {
    return limit 
      ? this.performanceLogs.slice(-limit)
      : [...this.performanceLogs];
  }

  /**
   * 获取审计日志
   */
  getAuditLogs(limit?: number): AuditLogEntry[] {
    return limit
      ? this.auditLogs.slice(-limit)
      : [...this.auditLogs];
  }

  /**
   * 获取性能统计
   */
  getPerformanceStats(): Record<string, {
    count: number;
    avgDuration: number;
    minDuration: number;
    maxDuration: number;
  }> {
    const stats: Record<string, any> = {};

    for (const entry of this.performanceLogs) {
      if (!stats[entry.operation]) {
        stats[entry.operation] = {
          count: 0,
          totalDuration: 0,
          minDuration: Infinity,
          maxDuration: 0
        };
      }

      const stat = stats[entry.operation];
      stat.count++;
      stat.totalDuration += entry.duration;
      stat.minDuration = Math.min(stat.minDuration, entry.duration);
      stat.maxDuration = Math.max(stat.maxDuration, entry.duration);
    }

    // 计算平均值
    for (const operation in stats) {
      stats[operation].avgDuration = stats[operation].totalDuration / stats[operation].count;
      delete stats[operation].totalDuration;
    }

    return stats;
  }

  // ==================== 清理 ====================

  /**
   * 清理旧日志
   */
  clearOldLogs(maxAge: number = 30 * 24 * 60 * 60 * 1000): void {
    const cutoff = Date.now() - maxAge;
    this.performanceLogs = this.performanceLogs.filter(e => e.startTime >= cutoff);
    this.auditLogs = this.auditLogs.filter(e => e.timestamp >= cutoff);
  }

  /**
   * 关闭日志器
   */
  async close(): Promise<void> {
    if (this.fileHandle) {
      await this.fileHandle.close();
      this.fileHandle = undefined;
    }
  }
}

/**
 * 创建高级日志器
 */
export function createAdvancedLogger(config?: Partial<AdvancedLoggerConfig>): AdvancedLogger {
  return new AdvancedLogger(config);
}

export default AdvancedLogger;


