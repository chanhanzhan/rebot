/**
 * 协议层抽象接口
 * 定义不同协议的消息编解码和处理逻辑
 */

import { EventEmitter } from 'events';
import { Logger, Message } from '../../core/type';
import { Transport, TransportMessage } from './transport';

/**
 * 协议类型
 */
export enum ProtocolType {
  RAW = 'raw',              // 原始数据协议
  JSON = 'json',            // JSON协议
  ONEBOT_V11 = 'onebot_v11', // OneBot v11协议
  ONEBOT_V12 = 'onebot_v12', // OneBot v12协议
  TELEGRAM = 'telegram',     // Telegram Bot API协议
  CUSTOM = 'custom'         // 自定义协议
}

/**
 * 协议配置
 */
export interface ProtocolConfig {
  type: ProtocolType;
  version?: string;
  encoding?: string;
  compression?: boolean;
  encryption?: {
    enabled: boolean;
    algorithm?: string;
    key?: string;
  };
  [key: string]: any; // 允许特定协议的自定义配置
}

/**
 * 协议消息
 */
export interface ProtocolMessage {
  id: string;
  type: string;
  timestamp: number;
  payload: any;
  headers?: Record<string, any>;
  metadata?: Record<string, any>;
}

/**
 * 协议处理器接口
 */
export interface Protocol extends EventEmitter {
  readonly type: ProtocolType;
  readonly config: ProtocolConfig;

  /**
   * 初始化协议处理器
   */
  initialize(transport: Transport): Promise<void>;

  /**
   * 销毁协议处理器
   */
  destroy(): Promise<void>;

  /**
   * 编码消息（框架消息 -> 传输消息）
   */
  encode(message: Message): Promise<TransportMessage>;

  /**
   * 解码消息（传输消息 -> 框架消息）
   */
  decode(transportMessage: TransportMessage): Promise<Message>;

  /**
   * 验证消息格式
   */
  validate(data: any): boolean;

  /**
   * 获取协议统计信息
   */
  getStats(): ProtocolStats;

  /**
   * 重置统计信息
   */
  resetStats(): void;
}

/**
 * 协议统计信息
 */
export interface ProtocolStats {
  messagesEncoded: number;
  messagesDecoded: number;
  encodingErrors: number;
  decodingErrors: number;
  validationErrors: number;
  averageEncodingTime: number;
  averageDecodingTime: number;
}

/**
 * 抽象协议基类
 */
export abstract class AbstractProtocol extends EventEmitter implements Protocol {
  protected transport?: Transport;
  protected logger: Logger;
  protected stats: ProtocolStats;

  constructor(
    public readonly type: ProtocolType,
    public readonly config: ProtocolConfig,
    logger: Logger
  ) {
    super();
    this.logger = logger.child(`protocol:${type}`);
    this.stats = {
      messagesEncoded: 0,
      messagesDecoded: 0,
      encodingErrors: 0,
      decodingErrors: 0,
      validationErrors: 0,
      averageEncodingTime: 0,
      averageDecodingTime: 0
    };
  }

  /**
   * 初始化协议处理器
   */
  async initialize(transport: Transport): Promise<void> {
    this.transport = transport;
    this.logger.info('初始化协议处理器');

    // 监听传输层消息
    transport.on('message:received', this.handleTransportMessage.bind(this));

    await this.onInitialize();
    this.logger.info('协议处理器初始化完成');
  }

  /**
   * 销毁协议处理器
   */
  async destroy(): Promise<void> {
    this.logger.info('销毁协议处理器');

    if (this.transport) {
      this.transport.removeAllListeners('message:received');
    }

    await this.onDestroy();
    this.removeAllListeners();
    this.logger.info('协议处理器已销毁');
  }

  /**
   * 编码消息
   */
  async encode(message: Message): Promise<TransportMessage> {
    const startTime = Date.now();

    try {
      this.logger.debug('编码消息', { messageId: message.id, type: message.type });

      const transportMessage = await this.onEncode(message);

      const encodingTime = Date.now() - startTime;
      this.updateEncodingStats(encodingTime);

      this.logger.debug('消息编码完成', {
        messageId: message.id,
        encodingTime,
        transportMessageId: transportMessage.id
      });

      return transportMessage;

    } catch (error) {
      this.stats.encodingErrors++;
      this.logger.error('消息编码失败', error as Error, { messageId: message.id });
      throw error;
    }
  }

  /**
   * 解码消息
   */
  async decode(transportMessage: TransportMessage): Promise<Message> {
    const startTime = Date.now();

    try {
      this.logger.debug('解码消息', { transportMessageId: transportMessage.id });

      // 验证消息格式
      if (!this.validate(transportMessage.data)) {
        this.stats.validationErrors++;
        throw new Error('消息格式验证失败');
      }

      const message = await this.onDecode(transportMessage);

      const decodingTime = Date.now() - startTime;
      this.updateDecodingStats(decodingTime);

      this.logger.debug('消息解码完成', {
        transportMessageId: transportMessage.id,
        decodingTime,
        messageId: message.id,
        messageType: message.type
      });

      return message;

    } catch (error) {
      this.stats.decodingErrors++;
      this.logger.error('消息解码失败', error as Error, {
        transportMessageId: transportMessage.id
      });
      throw error;
    }
  }

  /**
   * 获取协议统计信息
   */
  getStats(): ProtocolStats {
    return { ...this.stats };
  }

  /**
   * 重置统计信息
   */
  resetStats(): void {
    this.stats = {
      messagesEncoded: 0,
      messagesDecoded: 0,
      encodingErrors: 0,
      decodingErrors: 0,
      validationErrors: 0,
      averageEncodingTime: 0,
      averageDecodingTime: 0
    };
  }

  /**
   * 处理传输层消息
   */
  private async handleTransportMessage(transportMessage: TransportMessage): Promise<void> {
    try {
      const message = await this.decode(transportMessage);
      this.emit('message:decoded', message);
    } catch (error) {
      this.logger.error('处理传输层消息失败', error as Error);
      this.emit('error', error);
    }
  }

  /**
   * 更新编码统计信息
   */
  private updateEncodingStats(encodingTime: number): void {
    this.stats.messagesEncoded++;
    this.stats.averageEncodingTime =
      (this.stats.averageEncodingTime * (this.stats.messagesEncoded - 1) + encodingTime) /
      this.stats.messagesEncoded;
  }

  /**
   * 更新解码统计信息
   */
  private updateDecodingStats(decodingTime: number): void {
    this.stats.messagesDecoded++;
    this.stats.averageDecodingTime =
      (this.stats.averageDecodingTime * (this.stats.messagesDecoded - 1) + decodingTime) /
      this.stats.messagesDecoded;
  }

  // ==================== 抽象方法 ====================

  /**
   * 子类实现：初始化逻辑
   */
  protected async onInitialize(): Promise<void> {
    // 默认实现：什么都不做
  }

  /**
   * 子类实现：销毁逻辑
   */
  protected async onDestroy(): Promise<void> {
    // 默认实现：什么都不做
  }

  /**
   * 子类实现：编码逻辑
   */
  protected abstract onEncode(message: Message): Promise<TransportMessage>;

  /**
   * 子类实现：解码逻辑
   */
  protected abstract onDecode(transportMessage: TransportMessage): Promise<Message>;

  /**
   * 子类实现：验证逻辑
   */
  abstract validate(data: any): boolean;
}

/**
 * 协议工厂接口
 */
export interface ProtocolFactory {
  /**
   * 创建协议处理器实例
   */
  create(config: ProtocolConfig, logger: Logger): Promise<Protocol>;

  /**
   * 获取支持的协议类型
   */
  getSupportedTypes(): ProtocolType[];

  /**
   * 验证配置
   */
  validateConfig(config: ProtocolConfig): boolean;
}

export default {
  ProtocolType,
  AbstractProtocol
};