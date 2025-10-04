/**
 * Socket传输层实现
 * 基于文件描述符的低级Socket通信
 */

import * as net from 'net';
import * as fs from 'fs';
import * as path from 'path';
import { Logger } from '../../core/type';
import {
  AbstractTransport,
  TransportType,
  TransportConfig,
  TransportMessage,
  TransportStatus
} from '../abstract/transport';

/**
 * Socket传输层配置
 */
export interface SocketTransportConfig extends TransportConfig {
  type: TransportType.SOCKET;
  mode: 'tcp' | 'unix' | 'fd';

  // TCP模式配置
  tcp?: {
    host: string;
    port: number;
    family?: 4 | 6;
  };

  // Unix Socket模式配置
  unix?: {
    path: string;
    createDir?: boolean;
  };

  // 文件描述符模式配置
  fd?: {
    descriptor: number;
    readable?: boolean;
    writable?: boolean;
  };

  // 通用Socket选项
  keepAlive?: boolean;
  keepAliveInitialDelay?: number;
  noDelay?: boolean;
  encoding?: BufferEncoding;
  bufferSize?: number;
}

/**
 * Socket传输层实现
 */
export class SocketTransport extends AbstractTransport {
  private socket?: net.Socket;
  private server?: net.Server;
  private isServer: boolean = false;
  private buffer: Buffer = Buffer.alloc(0);
  private messageDelimiter: string = '\n';

  constructor(config: SocketTransportConfig, logger: Logger) {
    super(TransportType.SOCKET, config, logger);
    this.validateConfig();
  }

  get socketConfig(): SocketTransportConfig {
    return this.config as SocketTransportConfig;
  }

  /**
   * 连接Socket
   */
  protected async onConnect(): Promise<void> {
    const config = this.socketConfig;

    switch (config.mode) {
      case 'tcp':
        await this.connectTcp();
        break;
      case 'unix':
        await this.connectUnix();
        break;
      case 'fd':
        await this.connectFileDescriptor();
        break;
      default:
        throw new Error(`不支持的Socket模式: ${config.mode}`);
    }

    this.setupSocketEvents();
    this.configureSocket();
  }

  /**
   * 断开Socket连接
   */
  protected async onDisconnect(): Promise<void> {
    return new Promise((resolve) => {
      if (this.socket) {
        this.socket.once('close', () => {
          this.socket = undefined;
          resolve();
        });
        this.socket.destroy();
      } else {
        resolve();
      }

      if (this.server) {
        this.server.close(() => {
          this.server = undefined;
        });
      }
    });
  }

  /**
   * 发送消息
   */
  protected async onSend(message: TransportMessage): Promise<void> {
    if (!this.socket) {
      throw new Error('Socket未连接');
    }

    return new Promise((resolve, reject) => {
      let data: Buffer;

      if (Buffer.isBuffer(message.data)) {
        data = message.data;
      } else if (typeof message.data === 'string') {
        data = Buffer.from(message.data + this.messageDelimiter, this.socketConfig.encoding || 'utf8');
      } else {
        data = Buffer.from(JSON.stringify(message.data) + this.messageDelimiter, 'utf8');
      }

      this.socket!.write(data, (error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });
  }

  // ==================== 私有方法 ====================

  /**
   * 验证配置
   */
  private validateConfig(): void {
    const config = this.socketConfig;

    if (!config.mode) {
      throw new Error('Socket模式未指定');
    }

    switch (config.mode) {
      case 'tcp':
        if (!config.tcp?.host || !config.tcp?.port) {
          throw new Error('TCP模式需要指定host和port');
        }
        break;
      case 'unix':
        if (!config.unix?.path) {
          throw new Error('Unix Socket模式需要指定path');
        }
        break;
      case 'fd':
        if (typeof config.fd?.descriptor !== 'number') {
          throw new Error('文件描述符模式需要指定descriptor');
        }
        break;
    }
  }

  /**
   * 连接TCP Socket
   */
  private async connectTcp(): Promise<void> {
    const config = this.socketConfig.tcp!;

    return new Promise((resolve, reject) => {
      this.socket = new net.Socket();

      this.socket.once('connect', () => {
        this.logger.info('TCP Socket连接成功', {
          host: config.host,
          port: config.port
        });
        resolve();
      });

      this.socket.once('error', (error) => {
        this.logger.error('TCP Socket连接失败', error);
        reject(error);
      });

      this.socket.connect(config.port, config.host);
    });
  }

  /**
   * 连接Unix Socket
   */
  private async connectUnix(): Promise<void> {
    const config = this.socketConfig.unix!;

    // 创建目录（如果需要）
    if (config.createDir) {
      const dir = path.dirname(config.path);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }

    return new Promise((resolve, reject) => {
      this.socket = new net.Socket();

      this.socket.once('connect', () => {
        this.logger.info('Unix Socket连接成功', { path: config.path });
        resolve();
      });

      this.socket.once('error', (error) => {
        this.logger.error('Unix Socket连接失败', error);
        reject(error);
      });

      this.socket.connect(config.path);
    });
  }

  /**
   * 连接文件描述符
   */
  private async connectFileDescriptor(): Promise<void> {
    const config = this.socketConfig.fd!;

    return new Promise((resolve, reject) => {
      try {
        // 从文件描述符创建Socket
        this.socket = new net.Socket({ fd: config.descriptor });

        this.logger.info('文件描述符Socket连接成功', {
          descriptor: config.descriptor,
          readable: config.readable,
          writable: config.writable
        });

        resolve();
      } catch (error) {
        this.logger.error('文件描述符Socket连接失败', error as Error);
        reject(error);
      }
    });
  }

  /**
   * 设置Socket事件监听
   */
  private setupSocketEvents(): void {
    if (!this.socket) return;

    this.socket.on('data', (data: Buffer) => {
      this.handleSocketData(data);
    });

    this.socket.on('close', (hadError: boolean) => {
      this.logger.info('Socket连接关闭', { hadError });
      this._status = TransportStatus.DISCONNECTED;
      this.emit('disconnected');
    });

    this.socket.on('error', (error: Error) => {
      this.logger.error('Socket错误', error);
      this._status = TransportStatus.ERROR;
      this.emit('error', error);
    });

    this.socket.on('timeout', () => {
      this.logger.warn('Socket超时');
      this.emit('timeout');
    });
  }

  /**
   * 配置Socket选项
   */
  private configureSocket(): void {
    if (!this.socket) return;

    const config = this.socketConfig;

    if (config.keepAlive) {
      this.socket.setKeepAlive(true, config.keepAliveInitialDelay || 0);
    }

    if (config.noDelay !== undefined) {
      this.socket.setNoDelay(config.noDelay);
    }

    if (config.timeout) {
      this.socket.setTimeout(config.timeout);
    }
  }

  /**
   * 处理Socket数据
   */
  private handleSocketData(data: Buffer): void {
    // 将新数据添加到缓冲区
    this.buffer = Buffer.concat([this.buffer, data]);

    // 按分隔符分割消息
    const delimiter = Buffer.from(this.messageDelimiter, 'utf8');
    let delimiterIndex: number;

    while ((delimiterIndex = this.buffer.indexOf(delimiter)) !== -1) {
      // 提取一条完整消息
      const messageData = this.buffer.slice(0, delimiterIndex);
      this.buffer = this.buffer.slice(delimiterIndex + delimiter.length);

      // 创建传输消息
      const transportMessage: TransportMessage = {
        id: this.generateMessageId(),
        timestamp: Date.now(),
        data: messageData,
        headers: {},
        metadata: {
          transport: 'socket',
          encoding: this.socketConfig.encoding || 'utf8'
        }
      };

      this.handleReceivedMessage(transportMessage);
    }
  }

  /**
   * 生成消息ID
   */
  private generateMessageId(): string {
    return `socket_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}

/**
 * Socket传输层工厂
 */
export class SocketTransportFactory {
  static async create(config: SocketTransportConfig, logger: Logger): Promise<SocketTransport> {
    return new SocketTransport(config, logger);
  }

  static getSupportedTypes(): TransportType[] {
    return [TransportType.SOCKET];
  }

  static validateConfig(config: SocketTransportConfig): boolean {
    if (config.type !== TransportType.SOCKET) {
      return false;
    }

    if (!config.mode || !['tcp', 'unix', 'fd'].includes(config.mode)) {
      return false;
    }

    switch (config.mode) {
      case 'tcp':
        return !!(config.tcp?.host && config.tcp?.port);
      case 'unix':
        return !!config.unix?.path;
      case 'fd':
        return typeof config.fd?.descriptor === 'number';
      default:
        return false;
    }
  }
}

export default SocketTransport;