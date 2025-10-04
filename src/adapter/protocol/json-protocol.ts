/**
 * JSON协议实现
 * 基础的JSON消息编解码协议
 */

import { Logger, Message, MessageType, TextMessage, CommandMessage } from '../../core/type';
import {
  AbstractProtocol,
  ProtocolType,
  ProtocolConfig,
  ProtocolMessage
} from '../abstract/protocol';
import { TransportMessage } from '../abstract/transport';

/**
 * JSON协议配置
 */
export interface JsonProtocolConfig extends ProtocolConfig {
  type: ProtocolType.JSON;
  messageFormat?: {
    timestampField?: string;
    typeField?: string;
    contentField?: string;
    userIdField?: string;
    metadataField?: string;
  };
  validation?: {
    strict?: boolean;
    requiredFields?: string[];
    maxMessageSize?: number;
  };
  transformation?: {
    camelCase?: boolean;
    snakeCase?: boolean;
    customMapping?: Record<string, string>;
  };
}

/**
 * JSON协议消息格式
 */
interface JsonMessage {
  id: string;
  type: string;
  timestamp: number;
  userId?: string;
  content: any;
  metadata?: Record<string, any>;
  [key: string]: any;
}

/**
 * JSON协议实现
 */
export class JsonProtocol extends AbstractProtocol {
  constructor(config: JsonProtocolConfig, logger: Logger) {
    super(ProtocolType.JSON, config, logger);
  }

  get jsonConfig(): JsonProtocolConfig {
    return this.config as JsonProtocolConfig;
  }

  /**
   * 编码消息（框架消息 -> 传输消息）
   */
  protected async onEncode(message: Message): Promise<TransportMessage> {
    const config = this.jsonConfig;
    const format = config.messageFormat || {};

    // 构建JSON消息对象
    const jsonMessage: JsonMessage = {
      [format.timestampField || 'timestamp']: message.timestamp,
      [format.typeField || 'type']: message.type,
      [format.contentField || 'content']: message.content,
      id: message.id
    };

    // 添加用户ID（如果存在）
    if (message.userId) {
      jsonMessage[format.userIdField || 'userId'] = message.userId;
    }

    // 添加特定消息类型的字段
    if (message.type === MessageType.COMMAND) {
      const cmdMessage = message as CommandMessage;
      jsonMessage.command = cmdMessage.command;
      jsonMessage.args = cmdMessage.args;
      if (cmdMessage.rawContent) {
        jsonMessage.rawContent = cmdMessage.rawContent;
      }
    }

    // 添加元数据
    const metadata: Record<string, any> = {};

    // 复制消息的其他属性到元数据
    Object.keys(message).forEach(key => {
      if (!['id', 'timestamp', 'type', 'content', 'userId', 'command', 'args', 'rawContent'].includes(key)) {
        metadata[key] = (message as any)[key];
      }
    });

    if (Object.keys(metadata).length > 0) {
      jsonMessage[format.metadataField || 'metadata'] = metadata;
    }

    // 应用转换规则
    const transformedMessage = this.applyTransformation(jsonMessage);

    // 验证消息大小
    if (config.validation?.maxMessageSize) {
      const messageSize = Buffer.byteLength(JSON.stringify(transformedMessage), 'utf8');
      if (messageSize > config.validation.maxMessageSize) {
        throw new Error(`消息大小超过限制: ${messageSize} > ${config.validation.maxMessageSize}`);
      }
    }

    return {
      id: this.generateTransportMessageId(),
      timestamp: Date.now(),
      data: transformedMessage,
      headers: {
        'Content-Type': 'application/json',
        'Message-Type': message.type,
        'Message-Id': message.id
      },
      metadata: {
        protocol: 'json',
        encoding: config.encoding || 'utf8',
        originalMessageId: message.id
      }
    };
  }

  /**
   * 解码消息（传输消息 -> 框架消息）
   */
  protected async onDecode(transportMessage: TransportMessage): Promise<Message> {
    const config = this.jsonConfig;
    const format = config.messageFormat || {};

    let jsonData: any;

    // 解析JSON数据
    if (typeof transportMessage.data === 'string') {
      jsonData = JSON.parse(transportMessage.data);
    } else if (Buffer.isBuffer(transportMessage.data)) {
      jsonData = JSON.parse(transportMessage.data.toString(config.encoding || 'utf8'));
    } else {
      jsonData = transportMessage.data;
    }

    // 反向转换字段名
    const normalizedData = this.reverseTransformation(jsonData);

    // 提取基础字段
    const messageId = normalizedData.id || this.generateMessageId();
    const timestamp = normalizedData[format.timestampField || 'timestamp'] || Date.now();
    const messageType = normalizedData[format.typeField || 'type'] || MessageType.TEXT;
    const content = normalizedData[format.contentField || 'content'] || '';
    const userId = normalizedData[format.userIdField || 'userId'];

    // 构建基础消息对象
    const baseMessage = {
      id: messageId,
      timestamp,
      type: messageType,
      content,
      userId
    };

    // 根据消息类型创建具体消息对象
    let message: Message;

    if (messageType === MessageType.COMMAND) {
      message = {
        ...baseMessage,
        type: MessageType.COMMAND,
        command: normalizedData.command || '',
        args: normalizedData.args || [],
        rawContent: normalizedData.rawContent || content
      } as CommandMessage;
    } else {
      message = {
        ...baseMessage,
        type: MessageType.TEXT
      } as TextMessage;
    }

    // 添加元数据和其他字段
    const metadata = normalizedData[format.metadataField || 'metadata'] || {};
    Object.keys(metadata).forEach(key => {
      (message as any)[key] = metadata[key];
    });

    // 添加其他直接字段
    Object.keys(normalizedData).forEach(key => {
      if (!['id', 'timestamp', 'type', 'content', 'userId', 'command', 'args', 'rawContent', 'metadata'].includes(key)) {
        (message as any)[key] = normalizedData[key];
      }
    });

    return message;
  }

  /**
   * 验证消息格式
   */
  validate(data: any): boolean {
    const config = this.jsonConfig;

    try {
      // 基础类型检查
      if (typeof data !== 'object' || data === null) {
        return false;
      }

      // 严格模式验证
      if (config.validation?.strict) {
        const format = config.messageFormat || {};
        const requiredFields = config.validation.requiredFields || [
          format.typeField || 'type',
          format.contentField || 'content'
        ];

        for (const field of requiredFields) {
          if (!(field in data)) {
            this.logger.debug('验证失败：缺少必需字段', { field, data });
            return false;
          }
        }
      }

      // 消息大小验证
      if (config.validation?.maxMessageSize) {
        const messageSize = Buffer.byteLength(JSON.stringify(data), 'utf8');
        if (messageSize > config.validation.maxMessageSize) {
          this.logger.debug('验证失败：消息大小超过限制', {
            size: messageSize,
            limit: config.validation.maxMessageSize
          });
          return false;
        }
      }

      return true;

    } catch (error) {
      this.logger.debug('验证失败：解析错误', { error: (error as Error).message });
      return false;
    }
  }

  // ==================== 私有方法 ====================

  /**
   * 应用字段转换
   */
  private applyTransformation(data: any): any {
    const config = this.jsonConfig.transformation;
    if (!config) return data;

    let result = { ...data };

    // 自定义字段映射
    if (config.customMapping) {
      const mapped: any = {};
      Object.keys(result).forEach(key => {
        const mappedKey = config.customMapping![key] || key;
        mapped[mappedKey] = result[key];
      });
      result = mapped;
    }

    // 驼峰命名转换
    if (config.camelCase) {
      result = this.toCamelCase(result);
    }

    // 下划线命名转换
    if (config.snakeCase) {
      result = this.toSnakeCase(result);
    }

    return result;
  }

  /**
   * 反向字段转换
   */
  private reverseTransformation(data: any): any {
    const config = this.jsonConfig.transformation;
    if (!config) return data;

    let result = { ...data };

    // 反向下划线命名转换
    if (config.snakeCase) {
      result = this.fromSnakeCase(result);
    }

    // 反向驼峰命名转换
    if (config.camelCase) {
      result = this.fromCamelCase(result);
    }

    // 反向自定义字段映射
    if (config.customMapping) {
      const reverseMapping: Record<string, string> = {};
      Object.entries(config.customMapping).forEach(([key, value]) => {
        reverseMapping[value] = key;
      });

      const mapped: any = {};
      Object.keys(result).forEach(key => {
        const mappedKey = reverseMapping[key] || key;
        mapped[mappedKey] = result[key];
      });
      result = mapped;
    }

    return result;
  }

  /**
   * 转换为驼峰命名
   */
  private toCamelCase(obj: any): any {
    if (typeof obj !== 'object' || obj === null) return obj;

    const result: any = {};
    Object.keys(obj).forEach(key => {
      const camelKey = key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
      result[camelKey] = typeof obj[key] === 'object' ? this.toCamelCase(obj[key]) : obj[key];
    });
    return result;
  }

  /**
   * 转换为下划线命名
   */
  private toSnakeCase(obj: any): any {
    if (typeof obj !== 'object' || obj === null) return obj;

    const result: any = {};
    Object.keys(obj).forEach(key => {
      const snakeKey = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
      result[snakeKey] = typeof obj[key] === 'object' ? this.toSnakeCase(obj[key]) : obj[key];
    });
    return result;
  }

  /**
   * 从驼峰命名转换
   */
  private fromCamelCase(obj: any): any {
    if (typeof obj !== 'object' || obj === null) return obj;

    const result: any = {};
    Object.keys(obj).forEach(key => {
      const snakeKey = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
      result[snakeKey] = typeof obj[key] === 'object' ? this.fromCamelCase(obj[key]) : obj[key];
    });
    return result;
  }

  /**
   * 从下划线命名转换
   */
  private fromSnakeCase(obj: any): any {
    if (typeof obj !== 'object' || obj === null) return obj;

    const result: any = {};
    Object.keys(obj).forEach(key => {
      const camelKey = key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
      result[camelKey] = typeof obj[key] === 'object' ? this.fromSnakeCase(obj[key]) : obj[key];
    });
    return result;
  }

  /**
   * 生成传输消息ID
   */
  private generateTransportMessageId(): string {
    return `json_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * 生成消息ID
   */
  private generateMessageId(): string {
    return `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}

/**
 * JSON协议工厂
 */
export class JsonProtocolFactory {
  static async create(config: JsonProtocolConfig, logger: Logger): Promise<JsonProtocol> {
    return new JsonProtocol(config, logger);
  }

  static getSupportedTypes(): ProtocolType[] {
    return [ProtocolType.JSON];
  }

  static validateConfig(config: JsonProtocolConfig): boolean {
    if (config.type !== ProtocolType.JSON) {
      return false;
    }

    // 验证消息格式配置
    if (config.messageFormat) {
      const format = config.messageFormat;
      if (format.timestampField && typeof format.timestampField !== 'string') {
        return false;
      }
      if (format.typeField && typeof format.typeField !== 'string') {
        return false;
      }
      if (format.contentField && typeof format.contentField !== 'string') {
        return false;
      }
    }

    // 验证验证配置
    if (config.validation) {
      const validation = config.validation;
      if (validation.maxMessageSize && (typeof validation.maxMessageSize !== 'number' || validation.maxMessageSize <= 0)) {
        return false;
      }
      if (validation.requiredFields && !Array.isArray(validation.requiredFields)) {
        return false;
      }
    }

    // 验证转换配置
    if (config.transformation) {
      const transformation = config.transformation;
      if (transformation.customMapping && typeof transformation.customMapping !== 'object') {
        return false;
      }
    }

    return true;
  }
}

export default JsonProtocol;