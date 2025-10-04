/**
 * OneBot协议实现
 * 支持OneBot v11和v12协议标准
 */

import { Logger, Message, MessageType, TextMessage, CommandMessage } from '../../core/type';
import {
  AbstractProtocol,
  ProtocolType,
  ProtocolConfig
} from '../abstract/protocol';
import { TransportMessage } from '../abstract/transport';

/**
 * OneBot协议版本
 */
export enum OneBotVersion {
  V11 = 'v11',
  V12 = 'v12'
}

/**
 * OneBot协议配置
 */
export interface OneBotProtocolConfig extends ProtocolConfig {
  type: ProtocolType.ONEBOT_V11 | ProtocolType.ONEBOT_V12;
  version: OneBotVersion;
  botInfo?: {
    selfId: string;
    nickname?: string;
    platform?: string;
  };
  features?: {
    enableHeartbeat?: boolean;
    heartbeatInterval?: number;
    enableEcho?: boolean;
    enableRetcode?: boolean;
  };
  messageSegments?: {
    enableCQ?: boolean; // v11特性
    enableArrayFormat?: boolean; // v12特性
  };
}

/**
 * OneBot消息段类型(v11)
 */
interface CQSegment {
  type: string;
  data: Record<string, any>;
}

/**
 * OneBot消息段类型(v12)
 */
interface MessageSegment {
  type: string;
  data: Record<string, any>;
}

/**
 * OneBot事件类型
 */
interface OneBotEvent {
  time: number;
  self_id: string;
  post_type: 'message' | 'notice' | 'request' | 'meta_event';
  [key: string]: any;
}

/**
 * OneBot动作请求
 */
interface OneBotAction {
  action: string;
  params?: Record<string, any>;
  echo?: string;
}

/**
 * OneBot动作响应
 */
interface OneBotResponse {
  status: 'ok' | 'failed';
  retcode: number;
  data?: any;
  message?: string;
  echo?: string;
}

/**
 * OneBot协议实现
 */
export class OneBotProtocol extends AbstractProtocol {
  private version: OneBotVersion;
  private selfId: string;

  constructor(config: OneBotProtocolConfig, logger: Logger) {
    super(config.type, config, logger);
    this.version = config.version;
    this.selfId = config.botInfo?.selfId || 'unknown';
  }

  get oneBotConfig(): OneBotProtocolConfig {
    return this.config as OneBotProtocolConfig;
  }

  /**
   * 编码消息（框架消息 -> OneBot格式）
   */
  protected async onEncode(message: Message): Promise<TransportMessage> {
    const config = this.oneBotConfig;

    let oneBotData: any;

    // 根据消息类型编码
    if (message.type === MessageType.TEXT || message.type === MessageType.COMMAND) {
      oneBotData = await this.encodeMessageEvent(message);
    } else {
      // 其他类型消息转换为自定义事件
      oneBotData = await this.encodeCustomEvent(message);
    }

    return {
      id: this.generateTransportMessageId(),
      timestamp: Date.now(),
      data: oneBotData,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': `OneBot/${this.version}`,
        'X-OneBot-Version': this.version,
        'X-Self-Id': this.selfId
      },
      metadata: {
        protocol: `onebot_${this.version}`,
        messageType: message.type,
        originalMessageId: message.id
      }
    };
  }

  /**
   * 解码消息（OneBot格式 -> 框架消息）
   */
  protected async onDecode(transportMessage: TransportMessage): Promise<Message> {
    let oneBotData: any;

    // 解析数据
    if (typeof transportMessage.data === 'string') {
      oneBotData = JSON.parse(transportMessage.data);
    } else if (Buffer.isBuffer(transportMessage.data)) {
      oneBotData = JSON.parse(transportMessage.data.toString('utf8'));
    } else {
      oneBotData = transportMessage.data;
    }

    // 根据OneBot数据类型解码
    if (this.isOneBotEvent(oneBotData)) {
      return await this.decodeEvent(oneBotData);
    } else if (this.isOneBotAction(oneBotData)) {
      return await this.decodeAction(oneBotData);
    } else if (this.isOneBotResponse(oneBotData)) {
      return await this.decodeResponse(oneBotData);
    } else {
      throw new Error('未知的OneBot数据格式');
    }
  }

  /**
   * 验证OneBot消息格式
   */
  validate(data: any): boolean {
    try {
      if (typeof data !== 'object' || data === null) {
        return false;
      }

      // 检查是否是有效的OneBot格式
      return this.isOneBotEvent(data) ||
             this.isOneBotAction(data) ||
             this.isOneBotResponse(data);

    } catch (error) {
      this.logger.debug('OneBot格式验证失败', { error: (error as Error).message });
      return false;
    }
  }

  // ==================== 编码方法 ====================

  /**
   * 编码消息事件
   */
  private async encodeMessageEvent(message: Message): Promise<OneBotEvent> {
    const content = this.encodeMessageContent(message.content);

    const event: OneBotEvent = {
      time: Math.floor(message.timestamp / 1000),
      self_id: this.selfId,
      post_type: 'message',
      message_type: 'private', // 默认私聊
      sub_type: 'friend',
      message_id: parseInt(message.id.replace(/\D/g, '').slice(-8)) || Math.floor(Math.random() * 1000000),
      user_id: message.userId || 'unknown',
      message: content,
      raw_message: message.content,
      font: 0,
      sender: {
        user_id: message.userId || 'unknown',
        nickname: 'Unknown',
        card: '',
        role: 'member'
      }
    };

    // v12格式调整
    if (this.version === OneBotVersion.V12) {
      event.detail_type = 'private';
      delete event.sub_type;
      delete event.font;
    }

    return event;
  }

  /**
   * 编码自定义事件
   */
  private async encodeCustomEvent(message: Message): Promise<OneBotEvent> {
    return {
      time: Math.floor(message.timestamp / 1000),
      self_id: this.selfId,
      post_type: 'meta_event',
      meta_event_type: 'custom',
      sub_type: message.type,
      data: {
        id: message.id,
        content: message.content,
        userId: message.userId,
        type: message.type
      }
    };
  }

  /**
   * 编码消息内容
   */
  private encodeMessageContent(content: string): any {
    const config = this.oneBotConfig;

    if (this.version === OneBotVersion.V11) {
      // v11使用CQ码或数组格式
      if (config.messageSegments?.enableCQ) {
        return this.encodeToCQCode(content);
      } else {
        return [{ type: 'text', data: { text: content } }];
      }
    } else {
      // v12使用消息段数组
      return [{ type: 'text', data: { text: content } }];
    }
  }

  /**
   * 编码为CQ码格式
   */
  private encodeToCQCode(content: string): string {
    // 简单的文本消息直接返回
    if (typeof content === 'string') {
      return content;
    }

    // 这里可以扩展更复杂的CQ码编码逻辑
    return String(content);
  }

  // ==================== 解码方法 ====================

  /**
   * 解码事件
   */
  private async decodeEvent(event: OneBotEvent): Promise<Message> {
    const messageId = this.generateMessageId();
    const timestamp = (event.time || Date.now() / 1000) * 1000;

    if (event.post_type === 'message') {
      return await this.decodeMessageEvent(event, messageId, timestamp);
    } else {
      return await this.decodeOtherEvent(event, messageId, timestamp);
    }
  }

  /**
   * 解码消息事件
   */
  private async decodeMessageEvent(event: any, messageId: string, timestamp: number): Promise<Message> {
    const content = this.decodeMessageContent(event.message || event.raw_message || '');
    const userId = String(event.user_id || event.sender?.user_id || 'unknown');

    // 检查是否是命令消息
    if (content.startsWith('/')) {
      const parts = content.slice(1).split(/\s+/);
      const command = parts[0];
      const args = parts.slice(1);

      return {
        id: messageId,
        timestamp,
        type: MessageType.COMMAND,
        content,
        userId,
        command,
        args,
        rawContent: content
      } as CommandMessage;
    } else {
      return {
        id: messageId,
        timestamp,
        type: MessageType.TEXT,
        content,
        userId
      } as TextMessage;
    }
  }

  /**
   * 解码其他事件
   */
  private async decodeOtherEvent(event: OneBotEvent, messageId: string, timestamp: number): Promise<Message> {
    return {
      id: messageId,
      timestamp,
      type: MessageType.TEXT,
      content: JSON.stringify(event),
      userId: String(event.self_id || 'system')
    } as TextMessage;
  }

  /**
   * 解码动作请求
   */
  private async decodeAction(action: OneBotAction): Promise<Message> {
    const messageId = this.generateMessageId();
    const timestamp = Date.now();

    return {
      id: messageId,
      timestamp,
      type: MessageType.COMMAND,
      content: `/${action.action}`,
      userId: 'system',
      command: action.action,
      args: action.params ? Object.values(action.params).map(String) : [],
      rawContent: `/${action.action}`,
      echo: action.echo
    } as CommandMessage & { echo?: string };
  }

  /**
   * 解码动作响应
   */
  private async decodeResponse(response: OneBotResponse): Promise<Message> {
    const messageId = this.generateMessageId();
    const timestamp = Date.now();

    const content = response.status === 'ok'
      ? `操作成功: ${JSON.stringify(response.data || {})}`
      : `操作失败: ${response.message || '未知错误'}`;

    return {
      id: messageId,
      timestamp,
      type: MessageType.TEXT,
      content,
      userId: 'system',
      echo: response.echo,
      retcode: response.retcode,
      status: response.status
    } as TextMessage & { echo?: string; retcode: number; status: string };
  }

  /**
   * 解码消息内容
   */
  private decodeMessageContent(message: any): string {
    if (typeof message === 'string') {
      // CQ码格式，需要解析
      return this.decodeCQCode(message);
    } else if (Array.isArray(message)) {
      // 消息段数组格式
      return this.decodeMessageSegments(message);
    } else {
      return String(message);
    }
  }

  /**
   * 解码CQ码
   */
  private decodeCQCode(cqCode: string): string {
    // 简单的CQ码解码，提取文本内容
    return cqCode.replace(/\[CQ:[^\]]+\]/g, '[媒体内容]');
  }

  /**
   * 解码消息段
   */
  private decodeMessageSegments(segments: any[]): string {
    return segments.map(segment => {
      if (segment.type === 'text') {
        return segment.data?.text || '';
      } else {
        return `[${segment.type}]`;
      }
    }).join('');
  }

  // ==================== 工具方法 ====================

  /**
   * 检查是否是OneBot事件
   */
  private isOneBotEvent(data: any): boolean {
    return data && typeof data.post_type === 'string' && typeof data.time === 'number';
  }

  /**
   * 检查是否是OneBot动作
   */
  private isOneBotAction(data: any): boolean {
    return data && typeof data.action === 'string';
  }

  /**
   * 检查是否是OneBot响应
   */
  private isOneBotResponse(data: any): boolean {
    return data && typeof data.status === 'string' && typeof data.retcode === 'number';
  }

  /**
   * 生成传输消息ID
   */
  private generateTransportMessageId(): string {
    return `onebot_${this.version}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * 生成消息ID
   */
  private generateMessageId(): string {
    return `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}

/**
 * OneBot协议工厂
 */
export class OneBotProtocolFactory {
  static async create(config: OneBotProtocolConfig, logger: Logger): Promise<OneBotProtocol> {
    return new OneBotProtocol(config, logger);
  }

  static getSupportedTypes(): ProtocolType[] {
    return [ProtocolType.ONEBOT_V11, ProtocolType.ONEBOT_V12];
  }

  static validateConfig(config: OneBotProtocolConfig): boolean {
    if (![ProtocolType.ONEBOT_V11, ProtocolType.ONEBOT_V12].includes(config.type)) {
      return false;
    }

    if (!config.version || ![OneBotVersion.V11, OneBotVersion.V12].includes(config.version)) {
      return false;
    }

    // 验证版本和类型匹配
    if (config.type === ProtocolType.ONEBOT_V11 && config.version !== OneBotVersion.V11) {
      return false;
    }

    if (config.type === ProtocolType.ONEBOT_V12 && config.version !== OneBotVersion.V12) {
      return false;
    }

    // 验证bot信息
    if (config.botInfo && typeof config.botInfo.selfId !== 'string') {
      return false;
    }

    return true;
  }
}

export default OneBotProtocol;