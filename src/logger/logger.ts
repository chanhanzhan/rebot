import { LogLevel } from '../core/type';
import { formatLog, formatError, COLORS } from './formatter';

/**
 * 日志记录器接口
 */
export interface Logger {
  /**
   * 记录 trace 级别日志
   * @param message 日志消息
   * @param meta 元数据
   */
  trace(message: string, ...meta: any[]): void;

  /**
   * 记录 debug 级别日志
   * @param message 日志消息
   * @param meta 元数据
   */
  debug(message: string, ...meta: any[]): void;

  /**
   * 记录 info 级别日志
   * @param message 日志消息
   * @param meta 元数据
   */
  info(message: string, ...meta: any[]): void;

  /**
   * 记录 warn 级别日志
   * @param message 日志消息
   * @param meta 元数据
   */
  warn(message: string, ...meta: any[]): void;

  /**
   * 记录 error 级别日志
   * @param message 日志消息
   * @param meta 元数据
   */
  error(message: string, ...meta: any[]): void;

  /**
   * 记录 fatal 级别日志
   * @param message 日志消息
   * @param meta 元数据
   */
  fatal(message: string, ...meta: any[]): void;

  /**
   * 设置日志级别
   * @param level 日志级别
   */
  setLevel(level: LogLevel): void;

  /**
   * 获取当前日志级别
   */
  getLevel(): LogLevel;

  /**
   * 创建子日志记录器
   * @param context 上下文名称
   */
  child(context: string): Logger;
}

/**
 * 日志传输接口
 */
export interface Transport {
  /**
   * 传输日志消息
   * @param level 日志级别
   * @param message 日志消息
   * @param meta 元数据
   */
  log(level: LogLevel, message: string, ...meta: any[]): void;

  /**
   * 关闭传输
   */
  close(): void;
}

/**
 * 控制台传输实现
 */
export class ConsoleTransport implements Transport {
  private hideInternalLogs: boolean = false;

  constructor(hideInternalLogs: boolean = false) {
    this.hideInternalLogs = hideInternalLogs;
  }

  /**
   * 判断是否为框架内部日志
   */
  private isInternalLog(message: string): boolean {
    if (!this.hideInternalLogs) {
      return false;
    }

    // 过滤框架内部的详细日志关键词
    const internalPatterns = [
      /^Phase \w+:/,
      /^\[operation-tracker\]/,
      /^Framework initialization/,
      /^Framework started successfully$/,
      /发送事件$/,
      /事件发送完成$/,
      /事件监听器已注册$/,
      /已移除所有事件监听器$/,
      /^Starting framework$/,
      /清理操作历史$/,
      /开始操作$/,
      /更新操作$/,
      /^\[adapter-loader\] 创建适配器实例$/,
      /^\[adapter-loader\] 加载适配器模块$/,
      /^\[adapter-loader\] 适配器模块加载成功$/,
      /^\[adapter-loader\] 适配器实例创建成功$/,
      /初始化适配器$/,
      /适配器初始化完成$/,
      /启动适配器$/,
      /适配器启动完成$/,
      /停止适配器$/,
      /销毁适配器$/,
      /适配器已停止$/,
      /适配器已销毁$/,
      /^Adapter loaded:/,
      /^Adapter stopped:/,
      /^Adapter destroyed:/,
      /^Framework stopped$/,
      /^Framework destroyed$/,
      /^Stopping framework$/,
      /^Destroying framework$/,
      /^\[permission-manager\]/,
      /^\[data-scope\]/,
      /数据库管理器初始化完成$/,
      /数据库连接已关闭$/,
      /控制台输入已关闭$/,
      /断开.*适配器连接$/,
      /.*适配器连接已断开$/,
      /.*适配器已销毁$/,
    ];

    return internalPatterns.some(pattern => pattern.test(message));
  }

  log(level: LogLevel, message: string, ...meta: any[]): void {
    // 过滤内部日志（除非是错误或警告）
    if (this.isInternalLog(message) && level !== LogLevel.ERROR && level !== LogLevel.FATAL && level !== LogLevel.WARN) {
      return;
    }

    // 解析元数据
    let metadata: Record<string, any> | undefined;
    let error: Error | undefined;

    // 检查元数据中是否包含错误对象
    if (meta.length > 0) {
      // 如果第一个参数是 Error 对象
      if (meta[0] instanceof Error) {
        error = meta[0];
        // 如果还有更多元数据
        if (meta.length > 1 && typeof meta[1] === 'object') {
          metadata = meta[1];
        }
      } 
      // 如果第一个参数是元数据对象
      else if (typeof meta[0] === 'object' && !Array.isArray(meta[0])) {
        metadata = meta[0];
        // 检查第二个参数是否是错误
        if (meta.length > 1 && meta[1] instanceof Error) {
          error = meta[1];
        }
      }
      // 如果是其他类型，包装成元数据
      else {
        metadata = { data: meta };
      }
    }

    // 使用格式化器生成美化的日志
    const formattedLog = formatLog({
      level,
      message,
      metadata,
      timestamp: Date.now(),
      enableColors: true,
    });

    // 根据日志级别选择不同的输出方法
    switch (level) {
      case LogLevel.ERROR:
      case LogLevel.FATAL:
        console.error(formattedLog);
        // 如果有错误对象，单独格式化并输出
        if (error) {
          console.error(formatError(error, true));
        }
        break;
      case LogLevel.WARN:
        console.warn(formattedLog);
        break;
      default:
        console.log(formattedLog);
        break;
    }
  }

  close(): void {
    // 控制台传输不需要关闭操作
  }
}

/**
 * 文件传输实现
 */
export class FileTransport implements Transport {
  private readonly filePath: string;
  private fileHandle: any | null = null;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  async initialize(): Promise<void> {
    // 在实际实现中，这里会初始化文件句柄
    console.log(`文件传输已初始化，日志将写入: ${this.filePath}`);
  }

  log(level: LogLevel, message: string, ...meta: any[]): void {
    // 解析元数据
    let metadata: Record<string, any> | undefined;
    let error: Error | undefined;

    // 检查元数据中是否包含错误对象
    if (meta.length > 0) {
      if (meta[0] instanceof Error) {
        error = meta[0];
        if (meta.length > 1 && typeof meta[1] === 'object') {
          metadata = meta[1];
        }
      } else if (typeof meta[0] === 'object' && !Array.isArray(meta[0])) {
        metadata = meta[0];
        if (meta.length > 1 && meta[1] instanceof Error) {
          error = meta[1];
        }
      } else {
        metadata = { data: meta };
      }
    }

    // 使用格式化器生成日志（文件不需要颜色）
    let logMessage = formatLog({
      level,
      message,
      metadata,
      timestamp: Date.now(),
      enableColors: false,
    });

    // 如果有错误对象，添加到日志
    if (error) {
      logMessage += '\n' + formatError(error, false);
    }

    // 添加换行符
    logMessage += '\n';

    // 在实际实现中，这里会将日志消息写入文件
    // 由于项目使用 Bun，可以使用 Bun.write 或 Bun.file API
    // console.log(`[文件传输] ${logMessage}`);
  }

  close(): void {
    if (this.fileHandle) {
      // 在实际实现中，这里会关闭文件句柄
      this.fileHandle = null;
      console.log(`文件传输已关闭: ${this.filePath}`);
    }
  }
}

/**
 * 日志记录器实现
 */
export class LoggerImpl implements Logger {
  private level: LogLevel = LogLevel.INFO;
  private readonly transports: Transport[] = [];

  constructor(level?: LogLevel, hideInternalLogs: boolean = false) {
    if (level !== undefined) {
      this.level = level;
    }

    // 默认添加控制台传输，支持过滤内部日志
    this.addTransport(new ConsoleTransport(hideInternalLogs));
  }

  trace(message: string, ...meta: any[]): void {
    if (this.level >= LogLevel.TRACE) {
      this.log(LogLevel.TRACE, message, ...meta);
    }
  }

  debug(message: string, ...meta: any[]): void {
    if (this.level >= LogLevel.DEBUG) {
      this.log(LogLevel.DEBUG, message, ...meta);
    }
  }

  info(message: string, ...meta: any[]): void {
    if (this.level >= LogLevel.INFO) {
      this.log(LogLevel.INFO, message, ...meta);
    }
  }

  warn(message: string, ...meta: any[]): void {
    if (this.level >= LogLevel.WARN) {
      this.log(LogLevel.WARN, message, ...meta);
    }
  }

  error(message: string, ...meta: any[]): void {
    if (this.level >= LogLevel.ERROR) {
      this.log(LogLevel.ERROR, message, ...meta);
    }
  }

  fatal(message: string, ...meta: any[]): void {
    if (this.level >= LogLevel.FATAL) {
      this.log(LogLevel.FATAL, message, ...meta);
    }
  }

  private log(level: LogLevel, message: string, ...meta: any[]): void {
    // 将日志消息传递给所有传输
    for (const transport of this.transports) {
      try {
        transport.log(level, message, ...meta);
      } catch (error) {
        // 如果传输失败，记录错误但不中断其他传输
        console.error('日志传输失败:', error);
      }
    }
  }

  setLevel(level: LogLevel): void {
    this.level = level;
  }

  getLevel(): LogLevel {
    return this.level;
  }

  /**
   * 添加传输
   * @param transport 日志传输
   */
  addTransport(transport: Transport): void {
    this.transports.push(transport);
  }

  /**
   * 移除传输
   * @param transport 日志传输
   */
  removeTransport(transport: Transport): void {
    const index = this.transports.indexOf(transport);
    if (index !== -1) {
      this.transports.splice(index, 1);
      transport.close();
    }
  }

  /**
   * 创建子日志记录器
   * @param context 上下文名称
   */
  child(context: string): Logger {
    return new ChildLogger(this, context);
  }

  /**
   * 关闭所有传输
   */
  close(): void {
    for (const transport of this.transports) {
      transport.close();
    }
    this.transports.length = 0;
  }
}

/**
 * 子日志记录器实现
 */
export class ChildLogger implements Logger {
  private parent: LoggerImpl;
  private context: string;

  constructor(parent: LoggerImpl, context: string) {
    this.parent = parent;
    this.context = context;
  }

  trace(message: string, ...meta: any[]): void {
    this.parent.trace(`[${this.context}] ${message}`, ...meta);
  }

  debug(message: string, ...meta: any[]): void {
    this.parent.debug(`[${this.context}] ${message}`, ...meta);
  }

  info(message: string, ...meta: any[]): void {
    this.parent.info(`[${this.context}] ${message}`, ...meta);
  }

  warn(message: string, ...meta: any[]): void {
    this.parent.warn(`[${this.context}] ${message}`, ...meta);
  }

  error(message: string, ...meta: any[]): void {
    this.parent.error(`[${this.context}] ${message}`, ...meta);
  }

  fatal(message: string, ...meta: any[]): void {
    this.parent.fatal(`[${this.context}] ${message}`, ...meta);
  }

  setLevel(level: LogLevel): void {
    this.parent.setLevel(level);
  }

  getLevel(): LogLevel {
    return this.parent.getLevel();
  }

  child(context: string): Logger {
    return new ChildLogger(this.parent, `${this.context}:${context}`);
  }
}

// 创建默认日志记录器实例（默认启用内部日志过滤）
export const logger = new LoggerImpl(LogLevel.INFO, true);

export default logger;