/**
 * Telegram平台适配器工厂
 * 负责创建和配置Telegram适配器实例
 */

import { Logger, EventBus, DataScopeManager } from '../../../core/type';
import { AdapterFactory, AdapterConfig } from '../../abstract/adapter';
import { TelegramAdapter, TelegramAdapterConfig, TelegramMode } from './adapter';
import { TransportType } from '../../abstract/transport';
import { ProtocolType } from '../../abstract/protocol';

/**
 * Telegram适配器工厂实现
 */
export class TelegramAdapterFactory implements AdapterFactory {
  /**
   * 创建Telegram适配器实例
   */
  static async create(
    id: string,
    config: TelegramAdapterConfig,
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ): Promise<TelegramAdapter> {
    // 验证配置
    if (!this.validateConfig(config)) {
      throw new Error('Telegram适配器配置验证失败');
    }

    // 创建适配器实例
    const adapter = new TelegramAdapter(
      id,
      'telegram',
      config,
      logger,
      eventBus,
      dataScopeManager
    );

    logger.info('Telegram适配器创建成功', {
      id,
      mode: config.telegram.mode,
      transportType: config.transport.type,
      protocolType: config.protocol.type
    });

    return adapter;
  }

  /**
   * 获取支持的适配器类型
   */
  static getSupportedTypes(): string[] {
    return ['telegram', 'telegram_bot', 'telegram_userbot'];
  }

  /**
   * 验证适配器配置
   */
  static validateConfig(config: TelegramAdapterConfig): boolean {
    try {
      // 验证基础配置
      if (!config || typeof config !== 'object') {
        return false;
      }

      // 验证Telegram配置
      if (!config.telegram || !config.telegram.mode) {
        return false;
      }

      // 验证不同模式的配置
      switch (config.telegram.mode) {
        case TelegramMode.BOT_API:
          if (!config.telegram.botApi || !config.telegram.botApi.token) {
            return false;
          }
          break;

        case TelegramMode.USER_BOT:
          if (!config.telegram.userBot ||
              !config.telegram.userBot.apiId ||
              !config.telegram.userBot.apiHash) {
            return false;
          }
          break;

        case TelegramMode.WEBHOOK:
          if (!config.telegram.webhook || !config.telegram.webhook.url) {
            return false;
          }
          break;

        default:
          return false;
      }

      // 验证传输层配置
      if (!config.transport || ![TransportType.HTTP, TransportType.WEBSOCKET].includes(config.transport.type)) {
        return false;
      }

      // 验证协议层配置
      if (!config.protocol || ![ProtocolType.TELEGRAM, ProtocolType.JSON].includes(config.protocol.type)) {
        return false;
      }

      return true;

    } catch (error) {
      return false;
    }
  }

  /**
   * 生成默认配置
   */
  static generateDefaultConfig(
    mode: TelegramMode = TelegramMode.BOT_API,
    protocol: 'telegram' | 'json' = 'telegram'
  ): TelegramAdapterConfig {
    const protocolType = protocol === 'telegram' ? ProtocolType.TELEGRAM : ProtocolType.JSON;

    const baseConfig: TelegramAdapterConfig = {
      telegram: {
        mode,
        polling: {
          enabled: mode === TelegramMode.BOT_API,
          interval: 1000,
          limit: 100,
          timeout: 30
        },
        features: {
          enableMarkdown: true,
          enableHTML: true,
          enableInlineKeyboard: true,
          enableFileUpload: true,
          maxFileSize: 50 * 1024 * 1024, // 50MB
          enableMessageEditing: true,
          enableMessageDeletion: true
        }
      },
      transport: {
        type: TransportType.HTTP,
        config: {
          type: TransportType.HTTP,
          mode: 'client',
          client: {
            baseUrl: 'https://api.telegram.org',
            timeout: 30000,
            headers: {
              'Content-Type': 'application/json',
              'User-Agent': 'ReBot-Telegram-Adapter/1.0'
            }
          },
          timeout: 30000,
          retryAttempts: 3,
          retryInterval: 5000
        }
      },
      protocol: {
        type: protocolType,
        config: this.generateProtocolConfig(protocolType)
      }
    };

    // 根据模式设置具体配置
    switch (mode) {
      case TelegramMode.BOT_API:
        baseConfig.telegram.botApi = {
          token: '', // 需要用户提供
          apiUrl: 'https://api.telegram.org',
          timeout: 30000,
          allowedUpdates: ['message', 'callback_query', 'inline_query'],
          dropPendingUpdates: false
        };
        break;

      case TelegramMode.USER_BOT:
        baseConfig.telegram.userBot = {
          apiId: 0, // 需要用户提供
          apiHash: '', // 需要用户提供
          useIPv6: false,
          deviceModel: 'ReBot UserBot',
          systemVersion: '1.0',
          appVersion: '1.0',
          langCode: 'en'
        };
        break;

      case TelegramMode.WEBHOOK:
        baseConfig.telegram.webhook = {
          url: '', // 需要用户提供
          maxConnections: 40,
          allowedUpdates: ['message', 'callback_query', 'inline_query'],
          dropPendingUpdates: false
        };
        // Webhook模式需要服务器配置
        baseConfig.transport.config.mode = 'server';
        baseConfig.transport.config.server = {
          host: '0.0.0.0',
          port: 8443,
          cors: {
            enabled: false
          }
        };
        break;
    }

    return baseConfig;
  }

  /**
   * 生成协议配置
   */
  private static generateProtocolConfig(protocolType: ProtocolType): any {
    switch (protocolType) {
      case ProtocolType.TELEGRAM:
        return {
          type: ProtocolType.TELEGRAM,
          encoding: 'utf8',
          botInfo: {
            selfId: 'telegram_bot'
          },
          messageFormat: {
            parseMode: 'HTML', // 或 'Markdown', 'MarkdownV2'
            disableWebPagePreview: false,
            disableNotification: false,
            replyToMessageId: null
          },
          features: {
            enableInlineKeyboard: true,
            enableReplyKeyboard: true,
            enableForceReply: true,
            enableRemoveKeyboard: true
          }
        };

      case ProtocolType.JSON:
        return {
          type: ProtocolType.JSON,
          encoding: 'utf8',
          messageFormat: {
            timestampField: 'date',
            typeField: 'type',
            contentField: 'text',
            userIdField: 'from.id',
            metadataField: 'metadata'
          },
          validation: {
            strict: false,
            requiredFields: ['message_id', 'date', 'chat'],
            maxMessageSize: 4096 // Telegram消息长度限制
          }
        };

      default:
        throw new Error(`不支持的协议类型: ${protocolType}`);
    }
  }

  /**
   * 创建Bot API适配器
   */
  static async createBotApiAdapter(
    id: string,
    token: string,
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ): Promise<TelegramAdapter> {
    const config = this.generateDefaultConfig(TelegramMode.BOT_API, 'telegram');
    config.telegram.botApi!.token = token;

    // 设置认证头
    config.transport.config.client!.headers!['Authorization'] = `Bearer ${token}`;

    return await this.create(id, config, logger, eventBus, dataScopeManager);
  }

  /**
   * 创建UserBot适配器
   */
  static async createUserBotAdapter(
    id: string,
    apiId: number,
    apiHash: string,
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ): Promise<TelegramAdapter> {
    const config = this.generateDefaultConfig(TelegramMode.USER_BOT, 'telegram');
    config.telegram.userBot!.apiId = apiId;
    config.telegram.userBot!.apiHash = apiHash;

    return await this.create(id, config, logger, eventBus, dataScopeManager);
  }

  /**
   * 创建Webhook适配器
   */
  static async createWebhookAdapter(
    id: string,
    token: string,
    webhookUrl: string,
    port: number,
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ): Promise<TelegramAdapter> {
    const config = this.generateDefaultConfig(TelegramMode.WEBHOOK, 'telegram');
    config.telegram.botApi!.token = token;
    config.telegram.webhook!.url = webhookUrl;
    config.transport.config.server!.port = port;

    return await this.create(id, config, logger, eventBus, dataScopeManager);
  }

  /**
   * 从环境变量创建Bot适配器
   */
  static async createFromEnv(
    id: string,
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ): Promise<TelegramAdapter> {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token) {
      throw new Error('环境变量TELEGRAM_BOT_TOKEN未设置');
    }

    const webhookUrl = process.env.TELEGRAM_WEBHOOK_URL;
    const port = process.env.TELEGRAM_WEBHOOK_PORT ? parseInt(process.env.TELEGRAM_WEBHOOK_PORT) : undefined;

    if (webhookUrl && port) {
      // 使用Webhook模式
      return await this.createWebhookAdapter(id, token, webhookUrl, port, logger, eventBus, dataScopeManager);
    } else {
      // 使用轮询模式
      return await this.createBotApiAdapter(id, token, logger, eventBus, dataScopeManager);
    }
  }

  /**
   * 创建测试适配器（使用JSON协议）
   */
  static async createTestAdapter(
    id: string,
    token: string,
    logger: Logger,
    eventBus?: EventBus,
    dataScopeManager?: DataScopeManager
  ): Promise<TelegramAdapter> {
    const config = this.generateDefaultConfig(TelegramMode.BOT_API, 'json');
    config.telegram.botApi!.token = token;
    config.transport.config.client!.headers!['Authorization'] = `Bearer ${token}`;

    // 测试模式下启用更详细的日志
    config.telegram.polling!.interval = 2000; // 较慢的轮询间隔

    return await this.create(id, config, logger, eventBus, dataScopeManager);
  }

  /**
   * 验证Bot Token格式
   */
  static validateBotToken(token: string): boolean {
    // Telegram Bot Token格式: 数字:字母数字字符串
    const tokenRegex = /^\d+:[A-Za-z0-9_-]+$/;
    return tokenRegex.test(token);
  }

  /**
   * 验证Webhook URL格式
   */
  static validateWebhookUrl(url: string): boolean {
    try {
      const parsedUrl = new URL(url);
      return parsedUrl.protocol === 'https:' && parsedUrl.hostname !== '';
    } catch {
      return false;
    }
  }

  /**
   * 生成安全的Webhook秘钥
   */
  static generateWebhookSecret(): string {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let result = '';
    for (let i = 0; i < 32; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
  }
}

export default TelegramAdapterFactory;